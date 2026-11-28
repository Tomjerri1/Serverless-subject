import { TransactWriteCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from './lib/db.js';
import { json, parseBody } from './lib/http.js';

export const create = async (event) => {
  try {
    const body = parseBody(event);
    const { orgId, name, description } = body;
    if (!orgId || !name) return json(422, { errors: ['orgId and name required'] });

    const now = new Date().toISOString();
    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLE,
            Item: {
              PK: `ORG#${orgId}`,
              SK: `ORG#${orgId}`,
              name,
              description,
              version: 1,
              createdAt: now,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Put: {
            TableName: TABLE,
            Item: { PK: `ORGNAME#${name.toLowerCase()}`, SK: 'LOCK', orgId },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ],
    }));

    return json(201, { orgId, name, description, version: 1 });
  } catch (err) {
    if (err.name === 'TransactionCanceledException') {
      const [byId] = err.CancellationReasons ?? [];
      const who = byId?.Code === 'ConditionalCheckFailed' ? 'orgId' : 'name';
      return json(409, { error: `${who} already exists` });
    }
    return json(err.statusCode ?? 500, { error: err.message });
  }
};

export const update = async (event) => {
  try {
    const orgId = event.pathParameters?.orgId;
    const body = parseBody(event);
    const { name, description, version } = body;

    if (!name || typeof version !== 'number') {
      return json(422, { errors: ['name and numeric version are required'] });
    }

    const res = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { PK: `ORG#${orgId}`, SK: `ORG#${orgId}` },
      UpdateExpression: 'SET #n = :n, description = :d, version = :next, updatedAt = :t',
      ConditionExpression: 'attribute_exists(PK) AND version = :expected',
      ExpressionAttributeNames: { '#n': 'name' },
      ExpressionAttributeValues: {
        ':n': name,
        ':d': description ?? null,
        ':expected': version,
        ':next': version + 1,
        ':t': new Date().toISOString(),
      },
      ReturnValues: 'ALL_NEW',
    }));

    return json(200, {
      orgId,
      name: res.Attributes.name,
      description: res.Attributes.description,
      version: res.Attributes.version,
    });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return json(409, { error: 'organization not found or version conflict' });
    }
    return json(err.statusCode ?? 500, { error: err.message });
  }
};

export const get = async (event) => {
  try {
    const orgId = event.pathParameters?.orgId;
    const res = await ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': `ORG#${orgId}` },
    }));

    const items = res.Items ?? [];
    const orgItem = items.find((i) => i.SK === `ORG#${orgId}`);
    if (!orgItem) return json(404, { error: 'organization not found' });

    const users = items
      .filter((i) => i.SK.startsWith('USER#'))
      .map((u) => ({
        userId: u.SK.slice(5),
        name: u.name,
        email: u.email,
        version: u.version,
      }));

    return json(200, {
      orgId,
      name: orgItem.name,
      description: orgItem.description,
      version: orgItem.version,
      users,
    });
  } catch (err) {
    return json(err.statusCode ?? 500, { error: err.message });
  }
};