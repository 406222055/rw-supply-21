# 社区团购供应链全栈 Web 应用

`rw-supply` 是一个基于最小闭环实现的社区团购供应链系统，覆盖供应商建档、商品上架、团长建档、用户下单、供应商确认备货、团长确认到货和提货核销。

## 目录结构

```text
rw-supply/
├─ backend/
│  ├─ data.json
│  ├─ schema.sql
│  └─ server.js
├─ frontend/
│  ├─ index.html
│  ├─ script.js
│  └─ style.css
└─ README.md
```

## 启动方式

本项目使用 Node.js 原生能力实现，不需要安装第三方依赖。

```bash
cd D:\project\rw-supply\backend
node server.js
```

启动后访问：

- 前端页面：http://localhost:5186
- 初始化接口：http://localhost:5186/api/bootstrap

如需换端口：

```bash
$env:PORT=5190; node server.js
```

## 主要功能

- 运营总览：查看订单数、销售额、待供应确认、团长待处理、在售商品和库存预警。
- 供应商任务：按供应商和商品汇总待确认备货数量。
- 团长任务：展示已备货和已到团点订单，支持继续推进履约。
- 商品管理：新增商品，维护供应商、价格、库存、安全库存和上架状态。
- 档案管理：新增供应商和团长，保存联系人、社区、团点地址和结算周期。
- 订单履约：下单时自动扣减库存，状态按“待供应确认 -> 已备货 -> 已到团点 -> 已核销”推进。
- 取消回补：待供应确认的订单可取消，取消后自动回补库存。

## 数据说明

演示数据保存在 `backend/data.json`。后端每次新增供应商、团长、商品、订单或推进状态后都会写回该文件。

`backend/schema.sql` 提供关系型数据库建表脚本，包含供应商、商品、团长、订单、订单明细和订单事件，并带有主键、索引、外键、约束和初始化数据。

## 订单数据链路详解

一笔订单从用户下单到最终核销，涉及前端行为、后端处理和数据持久化三层协作。以下是完整的流转说明。

### 一、四层状态节点与触发角色

订单状态流转遵循固定路径：

```
待供应确认 → 已备货 → 已到团点 → 已核销
```

| 状态节点 | 触发角色 | 触发动作 | 对应代码位置 |
|---------|---------|---------|------------|
| 待供应确认 | 用户 | 提交订单 | [server.js L277](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L277-L277) |
| 已备货 | 供应商 | 确认备货 | [server.js L287-L305](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L287-L305) |
| 已到团点 | 团长 | 确认到货 | [server.js L287-L305](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L287-L305) |
| 已核销 | 团长 | 核销提货 | [server.js L287-L305](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L287-L305) |

状态流转由 `advanceOrder` 函数统一处理，根据当前状态自动推进到下一个节点。角色由前端通过 `role` 参数传入，若未传入则根据目标状态自动推断（推进到"已备货"时默认为供应商，其余默认为团长）。

### 二、下单时的库存扣减机制

下单流程在 [createOrder](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L229-L285) 函数中完成，库存扣减是其中的关键步骤：

1. **校验阶段**（先校验，后扣减）
   - 检查团长是否存在
   - 检查每个商品是否在售（`status === 'active'`）
   - 检查每个商品的库存是否充足（`product.stock >= quantity`）
   - 任一校验失败则抛出异常，不扣减任何库存

2. **扣减阶段**（原子性批量扣减）
   - 遍历所有商品，同步执行 `product.stock -= quantity`
   - 扣减发生在内存中的 `data` 对象上
   - 全部扣减完成后，再创建订单记录

3. **持久化阶段**
   - 订单创建成功后，由接口层调用 `writeData(data)` 将内存数据整体写回 `data.json`
   - 库存扣减与订单创建在同一次文件写入中完成

> 设计特点：采用"先校验后扣减"的同步模式，借助单线程 Node.js 天然避免并发冲突，但不适合高并发生产环境。

### 三、取消时的库存回补机制

取消订单由 [cancelOrder](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L307-L324) 函数处理：

1. **状态校验**：只有"待供应确认"状态的订单可以取消，其余状态不可取消
2. **库存回补**：遍历订单明细，逐个执行 `product.stock += item.quantity`
3. **状态变更**：订单状态改为"已取消"
4. **事件记录**：追加一条"运营 / 取消订单并回补库存"事件
5. **持久化**：由接口层统一写回 `data.json`

### 四、状态变更事件记录

事件记录在**后端业务逻辑层**产生，附着在订单对象的 `events` 数组中，随订单数据一起持久化。

每次状态变更都会产生一条事件记录，结构为：

```json
{
  "at": "2026-06-16 09:20:00",
  "role": "用户",
  "action": "提交订单"
}
```

事件产生的三个入口：

| 操作 | 产生位置 | 角色 | 动作描述 |
|-----|---------|-----|---------|
| 提交订单 | [createOrder](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L281-L281) | 用户 | 提交订单 |
| 状态推进 | [advanceOrder](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L299-L303) | 供应商/团长 | 推进到{状态} |
| 取消订单 | [cancelOrder](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js#L322-L322) | 运营 | 取消订单并回补库存 |

事件数组按时间顺序追加，形成完整的履约时间线。

### 五、前端状态感知机制

前端采用**"操作-全量刷新"**模式感知最新状态，不依赖 WebSocket 或轮询。

核心流程：

1. **页面加载**：调用 `/api/bootstrap` 获取全量数据，存入 `state` 对象并首次渲染
2. **用户操作**：点击按钮或提交表单，发送 POST 请求到后端
3. **后端响应**：处理完成后，返回完整的 `bootstrap` 数据（包含所有订单、商品、统计等）
4. **前端更新**：通过 [applyState](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/frontend/script.js#L67-L70) 函数用新数据覆盖 `state`，然后调用 `render()` 整体重渲染所有视图

关键代码：

```javascript
// 前端：提交操作后用全量数据刷新
async function submitForm(form, path, extraPayload, successMessage) {
  const nextState = await request(path, { method: 'POST', body: JSON.stringify(payload) });
  applyState(nextState); // 覆盖 state
  render();              // 整体重渲染（在 applyState 内部调用）
  toast(successMessage);
}
```

```javascript
// 后端：每个写操作接口都返回完整 bootstrap
if (req.method === 'POST' && pathname === '/api/orders') {
  createOrder(data, await parseBody(req));
  writeData(data);
  sendJson(res, 201, buildBootstrap(data)); // 返回全量数据
  return;
}
```

> 设计特点：简单直接，前端无需维护复杂的状态更新逻辑；代价是每次操作都返回全量数据，数据量大时效率较低。

### 六、三层流转关系总图

```
┌─────────────────────────────────────────────────────────────┐
│                      前端行为层 (script.js)                  │
│                                                             │
│  用户操作 → request() → 等待响应 → applyState() → render()  │
│     ↑                                                     │
│     └─────────────────────── Toast 提示 ────────────────────┘
└─────────────────────────────┬───────────────────────────────┘
                              │ HTTP (POST /api/...)
                              │ 请求体：业务参数
                              │ 响应体：完整 bootstrap 数据
┌─────────────────────────────▼───────────────────────────────┐
│                     后端处理层 (server.js)                    │
│                                                             │
│  接口层 (handleApi)                                          │
│     │                                                       │
│     ▼                                                       │
│  业务逻辑层                                                  │
│  ├─ createOrder  → 库存扣减 + 订单创建 + 事件记录            │
│  ├─ advanceOrder → 状态推进 + 事件记录                      │
│  └─ cancelOrder  → 库存回补 + 状态变更 + 事件记录            │
│     │                                                       │
│     ▼                                                       │
│  持久化层 (writeData) → 整体写回 data.json                   │
│     │                                                       │
│     ▼                                                       │
│  buildBootstrap → 组装全量数据返回前端                       │
└─────────────────────────────┬───────────────────────────────┘
                              │ 文件读写
┌─────────────────────────────▼───────────────────────────────┐
│                  数据持久化层 (data.json)                    │
│                                                             │
│  suppliers  suppliers  suppliers    orders                    │
│  ├─ id         ├─ id         ├─ id       ├─ id               │
│  ├─ name       ├─ name       ├─ name     ├─ orderNo          │
│  └─ ...        ├─ supplierId ├─ ...     ├─ status           │
│                 ├─ stock      └─ ...     ├─ items[]          │
│                 └─ ...                  └─ events[]         │
└─────────────────────────────────────────────────────────────┘
```

### 七、关键文件索引

| 层级 | 文件 | 核心函数/模块 |
|-----|------|-------------|
| 前端 | [script.js](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/frontend/script.js) | `loadData`、`applyState`、`render`、事件委托 |
| 后端 | [server.js](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/server.js) | `createOrder`、`advanceOrder`、`cancelOrder`、`buildBootstrap` |
| 数据 | [data.json](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/data.json) | 四大实体 + 订单内嵌 items/events |
| 数据库设计 | [schema.sql](file:///d:/project/work/work-r/rw-supply-代码理解-21/rw-supply-代码理解-21/backend/schema.sql) | 六张表 + 外键约束 + 索引 |

## 注意事项

- 当前版本适合本地演示和任务评审，不包含登录鉴权和生产级并发控制。
- 前端和接口由同一个 Node 服务提供，不需要额外配置跨域。
- 如果要重置演示数据，可以手动恢复或替换 `backend/data.json`。
