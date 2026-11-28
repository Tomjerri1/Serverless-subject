import { TransactWriteCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from './lib/db.js';
import { json, parseBody } from './lib/http.js';
import { validateUser, isValidEmail } from './lib/validate.js';

export const create = async (event) => {
  try {
    const orgId = event.pathParameters?.orgId;
    const body = parseBody(event);
    const errors = validateUser(body);
    if (errors.length > 0) return json(422, { errors });

    const { userId, name } = body;
    const email = body.email.trim().toLowerCase();
    const now = new Date().toISOString();

    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        {
          ConditionCheck: {
            TableName: TABLE,
            Key: { PK: `ORG#${orgId}`, SK: `ORG#${orgId}` },
            ConditionExpression: 'attribute_exists(PK)',
          },
        },
        {
          Put: {
            TableName: TABLE,
            Item: {
              PK: `ORG#${orgId}`,
              SK: `USER#${userId}`,
              name,
              email,
              version: 1,
              createdAt: now,
              GSI1PK: `EMAIL#${email}`,
              GSI1SK: `USER#${userId}`,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Put: {
            TableName: TABLE,
            Item: { PK: `EMAIL#${email}`, SK: 'LOCK', orgId, userId },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ],
    }));

    return json(201, { orgId, userId, name, email, version: 1 });
  } catch (err) {
    if (err.name === 'TransactionCanceledException') {
      const [orgCheck, userPut, emailLock] = err.CancellationReasons ?? [];
      if (orgCheck?.Code === 'ConditionalCheckFailed') {
        return json(404, { error: 'organization not found' });
      }
      if (userPut?.Code === 'ConditionalCheckFailed') {
        return json(409, { error: 'userId already exists' });
      }
      if (emailLock?.Code === 'ConditionalCheckFailed') {
        return json(409, { error: 'email already exists' });
      }
    }
    return json(err.statusCode ?? 500, { error: err.message });
  }
};

export const update = async (event) => {
  try {
    const { orgId, userId } = event.pathParameters ?? {};
    const body = parseBody(event);
    const { name, version } = body;

    if (!name || name.length > 100 || typeof version !== 'number') {
      return json(422, { errors: ['name (max 100) and numeric version are required'] });
    }

    const res = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: { PK: `ORG#${orgId}`, SK: `USER#${userId}` },
      UpdateExpression: 'SET #n = :n, version = :next, updatedAt = :t',
      ConditionExpression: 'attribute_exists(PK) AND version = :expected',
      ExpressionAttributeNames: { '#n': 'name' },
      ExpressionAttributeValues: {
        ':n': name,
        ':expected': version,
        ':next': version + 1,
        ':t': new Date().toISOString(),
      },
      ReturnValues: 'ALL_NEW',
    }));

    return json(200, {
      orgId,
      userId,
      name: res.Attributes.name,
      email: res.Attributes.email,
      version: res.Attributes.version,
    });
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      return json(409, { error: 'user not found or version conflict' });
    }
    return json(err.statusCode ?? 500, { error: err.message });
  }
};

export const findByEmail = async (event) => {
  try {
    const email = event.queryStringParameters?.email?.trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      return json(422, { errors: ['email is not valid'] });
    }

    const res = await ddb.send(new QueryCommand({
      TableName: TABLE,
      IndexName: 'EmailIndex',
      KeyConditionExpression: 'GSI1PK = :e',
      ExpressionAttributeValues: { ':e': `EMAIL#${email}` },
      Limit: 1,
    }));

    const item = res.Items?.[0];
    if (!item) return json(404, { error: 'user not found' });

    return json(200, {
      orgId: item.PK.slice(4),
      userId: item.SK.slice(5),
      name: item.name,
      email: item.email,
    });
  } catch (err) {
    return json(err.statusCode ?? 500, { error: err.message });
  }
};