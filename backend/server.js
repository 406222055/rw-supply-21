const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 5186);
const DATA_FILE = path.join(__dirname, 'data.json');
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
const STATUS_FLOW = ['待供应确认', '已备货', '已到团点', '已核销'];

function readData() {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function nowText() {
  const date = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function nextId(items) {
  return items.length ? Math.max(...items.map(item => Number(item.id))) + 1 : 1;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function requireFields(payload, fields) {
  const missing = fields.filter(field => payload[field] === undefined || payload[field] === null || String(payload[field]).trim() === '');
  if (missing.length) {
    throw new Error(`缺少字段：${missing.join('、')}`);
  }
}

function numberField(payload, field) {
  const value = Number(payload[field]);
  if (!Number.isFinite(value)) {
    throw new Error(`${field} 必须是数字`);
  }
  return value;
}

function getLeader(data, id) {
  return data.leaders.find(item => item.id === Number(id));
}

function getSupplier(data, id) {
  return data.suppliers.find(item => item.id === Number(id));
}

function getProduct(data, id) {
  return data.products.find(item => item.id === Number(id));
}

function enrichOrder(order, data) {
  const leader = getLeader(data, order.leaderId);
  return {
    ...order,
    leaderName: leader ? leader.name : '未知团长',
    community: leader ? leader.community : '',
    address: leader ? leader.address : '',
    items: order.items.map(item => {
      const supplier = getSupplier(data, item.supplierId);
      return {
        ...item,
        supplierName: supplier ? supplier.name : '未知供应商'
      };
    })
  };
}

function buildSummary(data) {
  const activeProducts = data.products.filter(item => item.status === 'active');
  const totalSales = data.orders
    .filter(order => order.status !== '已取消')
    .reduce((sum, order) => sum + Number(order.totalAmount), 0);
  return {
    supplierCount: data.suppliers.filter(item => item.status === 'active').length,
    leaderCount: data.leaders.filter(item => item.status === 'active').length,
    activeProductCount: activeProducts.length,
    orderCount: data.orders.length,
    waitingSupplyCount: data.orders.filter(order => order.status === '待供应确认').length,
    waitingLeaderCount: data.orders.filter(order => order.status === '已备货').length,
    finishedCount: data.orders.filter(order => order.status === '已核销').length,
    lowStockCount: data.products.filter(item => item.stock <= item.minStock).length,
    totalSales: Number(totalSales.toFixed(2))
  };
}

function buildSupplyTasks(data) {
  const rows = new Map();
  data.orders
    .filter(order => order.status === '待供应确认')
    .forEach(order => {
      order.items.forEach(item => {
        const key = `${item.supplierId}-${item.productId}`;
        const supplier = getSupplier(data, item.supplierId);
        const product = getProduct(data, item.productId);
        const current = rows.get(key) || {
          supplierId: item.supplierId,
          supplierName: supplier ? supplier.name : '未知供应商',
          productId: item.productId,
          productName: item.productName,
          category: product ? product.category : '',
          unit: item.unit,
          quantity: 0,
          orderCount: 0
        };
        current.quantity += Number(item.quantity);
        current.orderCount += 1;
        rows.set(key, current);
      });
    });
  return Array.from(rows.values()).sort((a, b) => a.supplierName.localeCompare(b.supplierName, 'zh-Hans'));
}

function buildLeaderTasks(data) {
  return data.orders
    .filter(order => order.status === '已备货' || order.status === '已到团点')
    .map(order => enrichOrder(order, data))
    .sort((a, b) => a.pickupTime.localeCompare(b.pickupTime));
}

function buildBootstrap(data) {
  return {
    suppliers: data.suppliers,
    products: data.products,
    leaders: data.leaders,
    orders: data.orders.map(order => enrichOrder(order, data)).sort((a, b) => b.id - a.id),
    summary: buildSummary(data),
    supplyTasks: buildSupplyTasks(data),
    leaderTasks: buildLeaderTasks(data),
    lowStockProducts: data.products.filter(item => item.stock <= item.minStock)
  };
}

function createSupplier(data, payload) {
  requireFields(payload, ['name', 'contactName', 'phone', 'category', 'settlementCycle']);
  const supplier = {
    id: nextId(data.suppliers),
    name: String(payload.name).trim(),
    contactName: String(payload.contactName).trim(),
    phone: String(payload.phone).trim(),
    category: String(payload.category).trim(),
    settlementCycle: String(payload.settlementCycle).trim(),
    status: 'active'
  };
  data.suppliers.push(supplier);
  return supplier;
}

function createLeader(data, payload) {
  requireFields(payload, ['name', 'community', 'phone', 'address']);
  const leader = {
    id: nextId(data.leaders),
    name: String(payload.name).trim(),
    community: String(payload.community).trim(),
    phone: String(payload.phone).trim(),
    address: String(payload.address).trim(),
    status: 'active'
  };
  data.leaders.push(leader);
  return leader;
}

function createProduct(data, payload) {
  requireFields(payload, ['supplierId', 'name', 'category', 'unit', 'purchasePrice', 'salePrice', 'stock', 'minStock']);
  const supplierId = Number(payload.supplierId);
  if (!getSupplier(data, supplierId)) {
    throw new Error('供应商不存在');
  }
  const product = {
    id: nextId(data.products),
    supplierId,
    name: String(payload.name).trim(),
    category: String(payload.category).trim(),
    unit: String(payload.unit).trim(),
    purchasePrice: numberField(payload, 'purchasePrice'),
    salePrice: numberField(payload, 'salePrice'),
    stock: numberField(payload, 'stock'),
    minStock: numberField(payload, 'minStock'),
    status: payload.status === 'inactive' ? 'inactive' : 'active'
  };
  if (product.purchasePrice < 0 || product.salePrice < 0 || product.stock < 0 || product.minStock < 0) {
    throw new Error('价格和库存不能小于 0');
  }
  data.products.push(product);
  return product;
}

function createOrder(data, payload) {
  requireFields(payload, ['leaderId', 'customerName', 'customerPhone', 'pickupTime']);
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('订单至少需要 1 个商品');
  }
  const leaderId = Number(payload.leaderId);
  if (!getLeader(data, leaderId)) {
    throw new Error('团长不存在');
  }
  const orderItems = payload.items.map(row => {
    const productId = Number(row.productId);
    const quantity = Number(row.quantity);
    const product = getProduct(data, productId);
    if (!product || product.status !== 'active') {
      throw new Error('订单中存在不可售商品');
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error('商品数量必须是正整数');
    }
    if (product.stock < quantity) {
      throw new Error(`${product.name} 库存不足`);
    }
    return { product, quantity };
  });

  orderItems.forEach(row => {
    row.product.stock -= row.quantity;
  });

  const id = nextId(data.orders);
  const createdAt = nowText();
  const items = orderItems.map(row => ({
    productId: row.product.id,
    productName: row.product.name,
    supplierId: row.product.supplierId,
    quantity: row.quantity,
    unit: row.product.unit,
    unitPrice: Number(row.product.salePrice),
    subtotal: Number((row.product.salePrice * row.quantity).toFixed(2))
  }));
  const totalAmount = Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  const order = {
    id,
    orderNo: `GB${createdAt.slice(0, 10).replace(/-/g, '')}${String(id).padStart(4, '0')}`,
    leaderId,
    customerName: String(payload.customerName).trim(),
    customerPhone: String(payload.customerPhone).trim(),
    pickupTime: String(payload.pickupTime).trim(),
    status: '待供应确认',
    totalAmount,
    createdAt,
    items,
    events: [{ at: createdAt, role: '用户', action: '提交订单' }]
  };
  data.orders.push(order);
  return order;
}

function advanceOrder(data, orderId, role) {
  const order = data.orders.find(item => item.id === Number(orderId));
  if (!order) {
    throw new Error('订单不存在');
  }
  const index = STATUS_FLOW.indexOf(order.status);
  if (index < 0 || index === STATUS_FLOW.length - 1) {
    throw new Error('当前状态不能继续推进');
  }
  const nextStatus = STATUS_FLOW[index + 1];
  const roleName = role || (nextStatus === '已备货' ? '供应商' : '团长');
  order.status = nextStatus;
  order.events.push({
    at: nowText(),
    role: roleName,
    action: `推进到${nextStatus}`
  });
  return order;
}

function cancelOrder(data, orderId) {
  const order = data.orders.find(item => item.id === Number(orderId));
  if (!order) {
    throw new Error('订单不存在');
  }
  if (order.status !== '待供应确认') {
    throw new Error('只有待供应确认的订单可以取消');
  }
  order.items.forEach(item => {
    const product = getProduct(data, item.productId);
    if (product) {
      product.stock += item.quantity;
    }
  });
  order.status = '已取消';
  order.events.push({ at: nowText(), role: '运营', action: '取消订单并回补库存' });
  return order;
}

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8'
  }[ext] || 'application/octet-stream';
}

function sendStatic(req, res, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(FRONTEND_DIR, requested));
  if (!filePath.startsWith(FRONTEND_DIR)) {
    sendError(res, 403, '禁止访问');
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendError(res, 404, '文件不存在');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    res.end(content);
  });
}

async function handleApi(req, res, pathname) {
  const data = readData();
  try {
    if (req.method === 'GET' && pathname === '/api/bootstrap') {
      sendJson(res, 200, buildBootstrap(data));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/suppliers') {
      createSupplier(data, await parseBody(req));
      writeData(data);
      sendJson(res, 201, buildBootstrap(data));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/leaders') {
      createLeader(data, await parseBody(req));
      writeData(data);
      sendJson(res, 201, buildBootstrap(data));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/products') {
      createProduct(data, await parseBody(req));
      writeData(data);
      sendJson(res, 201, buildBootstrap(data));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/orders') {
      createOrder(data, await parseBody(req));
      writeData(data);
      sendJson(res, 201, buildBootstrap(data));
      return;
    }
    const advanceMatch = pathname.match(/^\/api\/orders\/(\d+)\/advance$/);
    if (req.method === 'POST' && advanceMatch) {
      const payload = await parseBody(req);
      advanceOrder(data, advanceMatch[1], payload.role);
      writeData(data);
      sendJson(res, 200, buildBootstrap(data));
      return;
    }
    const cancelMatch = pathname.match(/^\/api\/orders\/(\d+)\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      cancelOrder(data, cancelMatch[1]);
      writeData(data);
      sendJson(res, 200, buildBootstrap(data));
      return;
    }
    sendError(res, 404, '接口不存在');
  } catch (error) {
    sendError(res, 400, error.message || '请求失败');
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url.pathname);
    return;
  }
  sendStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
  console.log(`rw-supply running at http://localhost:${PORT}`);
});
