# Лабораторна робота №5: HTTP API та DynamoDB на osls (Варіант 3)

## Модель даних та патерни доступу

Для застосунку обрано **однотабличний дизайн** (`lab5-api-dev`) з узагальненими ключами `PK` (Partition Key, String) та `SK` (Sort Key, String).

### Патерни доступу
1. **Створити організацію (`POST /organizations`)**: транзакція (`TransactWriteItems`) з двох `Put` з умовою `attribute_not_exists(PK)` - запис самої організації та елемента-замка унікальності назви.
2. **Додати користувача (`POST /organizations/{orgId}/users`)**: транзакція з трьох елементів - `ConditionCheck` існування організації, `Put` користувача та `Put` елемента-замка `EMAIL#<email>` для гарантії унікальності пошти.
3. **Оновити організацію / користувача (`PUT /organizations/{orgId}`, `PUT /organizations/{orgId}/users/{userId}`)**: `UpdateItem` за повним ключем з умовою оптимістичного блокування `attribute_exists(PK) AND version = :expected`.
4. **Отримати організацію з користувачами (`GET /organizations/{orgId}`)**: один запит `Query` за `PK = ORG#<orgId>`.
5. **Перевірити унікальність email**: умова `attribute_not_exists(PK)` на елементі-замку всередині транзакції, без попереднього читання (`Scan` або `GetItem`).
6. **Варіант 3 - Знайти користувача за email у будь-якій організації (`GET /users?email=...`)**: `Query` за глобальним вторинним індексом `EmailIndex` (`Limit: 1`).

Жоден патерн доступу не використовує операцію `Scan`.

### Структура елементів у таблиці
* **Організація**: `PK = ORG#<orgId>`, `SK = ORG#<orgId>`, атрибути: `name`, `description`, `version`, `createdAt`.
* **Користувач**: `PK = ORG#<orgId>`, `SK = USER#<userId>`, атрибути: `name`, `email`, `version`, `createdAt`, `GSI1PK = EMAIL#<email>`, `GSI1SK = USER#<userId>`.
* **Замок email**: `PK = EMAIL#<email>`, `SK = LOCK`, атрибути: `orgId`, `userId` (атрибута `GSI1PK` немає, тому в індекс він не потрапляє - розріджений індекс).
* **Замок назви організації**: `PK = ORGNAME#<name>`, `SK = LOCK`, атрибут: `orgId`.

### Глобальний вторинний індекс `EmailIndex` (Варіант 3)
* **Ключі індексу**: Partition Key - `GSI1PK`, Sort Key - `GSI1SK`.
* **Проєкція**: `INCLUDE` з атрибутами `name`, `email` (ключі основної таблиці `PK` та `SK` проєктуються автоматично, тому `orgId` та `userId` повертаються без додаткового читання з таблиці, а розмір індексу і вартість запису зменшуються порівняно з `ALL`).
* **Місткість**: 5 RCU / 5 WCU.
* **Узгодженість**: читання з GSI завжди узгоджене з часом (*eventual consistency*), оскільки індекс оновлюється асинхронно, а `ConsistentRead: true` для GSI не підтримується.

## Оцінка вартості
* **HTTP API (API Gateway)**: безстрокового Free Tier немає; ~1 500 запитів × \$1,00 / 1 млн ≈ **\$0,0015** (менше 0,2 цента).
* **DynamoDB**: 5 RCU / 5 WCU для таблиці + 5 RCU / 5 WCU для індексу `EmailIndex` = 10 RCU / 10 WCU, що вкладається у безстроковий Free Tier (25 RCU / 25 WCU на акаунт) - **$0,00**.
* **AWS Lambda та CloudWatch Logs**: у межах безкоштовного рівня - **$0,00**.