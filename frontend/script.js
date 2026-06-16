const state = {
  suppliers: [],
  products: [],
  leaders: [],
  orders: [],
  summary: {},
  supplyTasks: [],
  leaderTasks: [],
  lowStockProducts: []
};

const statusTone = {
  待供应确认: 'amber',
  已备货: 'blue',
  已到团点: 'green',
  已核销: 'green',
  已取消: 'red'
};

const nextAction = {
  待供应确认: { label: '供应商确认备货', role: '供应商' },
  已备货: { label: '团长确认到货', role: '团长' },
  已到团点: { label: '团长核销提货', role: '团长' }
};

function $(selector, root = document) {
  return root.querySelector(selector);
}

function $all(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

function money(value) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => el.classList.remove('show'), 2200);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || '请求失败');
  }
  return payload;
}

function applyState(payload) {
  Object.assign(state, payload);
  render();
}

async function loadData() {
  applyState(await request('/api/bootstrap'));
}

function formPayload(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function supplierName(id) {
  return state.suppliers.find(item => item.id === Number(id))?.name || '未知供应商';
}

function productOptions() {
  return state.products
    .filter(product => product.status === 'active' && product.stock > 0)
    .map(product => `<option value="${product.id}">${escapeHtml(product.name)} / 库存 ${product.stock}${escapeHtml(product.unit)}</option>`)
    .join('');
}

function renderSelects() {
  const suppliers = state.suppliers
    .filter(item => item.status === 'active')
    .map(item => `<option value="${item.id}">${escapeHtml(item.name)}</option>`)
    .join('');
  const leaders = state.leaders
    .filter(item => item.status === 'active')
    .map(item => `<option value="${item.id}">${escapeHtml(item.name)} / ${escapeHtml(item.community)}</option>`)
    .join('');

  $('[name="supplierId"]', $('#productForm')).innerHTML = suppliers;
  $('[name="leaderId"]', $('#orderForm')).innerHTML = leaders;
  $all('.order-product').forEach(select => {
    const current = select.value;
    select.innerHTML = productOptions();
    if (current) {
      select.value = current;
    }
  });
}

function renderMetrics() {
  const rows = [
    ['订单数', state.summary.orderCount || 0],
    ['销售额', money(state.summary.totalSales)],
    ['待供应确认', state.summary.waitingSupplyCount || 0],
    ['团长待处理', state.summary.waitingLeaderCount || 0],
    ['在售商品', state.summary.activeProductCount || 0],
    ['库存预警', state.summary.lowStockCount || 0]
  ];
  $('#metrics').innerHTML = rows.map(([label, value]) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join('');
}

function renderSupplyTasks() {
  $('#supplyRows').innerHTML = state.supplyTasks.length
    ? state.supplyTasks
        .map(
          item => `
            <tr>
              <td>${escapeHtml(item.supplierName)}</td>
              <td>${escapeHtml(item.productName)}<br /><span class="pill">${escapeHtml(item.category)}</span></td>
              <td>${item.quantity} ${escapeHtml(item.unit)}</td>
              <td>${item.orderCount}</td>
            </tr>
          `
        )
        .join('')
    : '<tr><td colspan="4">暂无待供应确认的商品</td></tr>';
}

function renderLeaderTasks() {
  $('#leaderTasks').innerHTML = state.leaderTasks.length
    ? state.leaderTasks
        .map(
          order => `
            <article class="task">
              <h3>${escapeHtml(order.orderNo)}</h3>
              <p>${escapeHtml(order.leaderName)} / ${escapeHtml(order.community)}</p>
              <p>${escapeHtml(order.customerName)} ${escapeHtml(order.customerPhone)}，${escapeHtml(order.pickupTime)}</p>
              <div class="meta">
                <span class="pill ${statusTone[order.status] || ''}">${escapeHtml(order.status)}</span>
                <span class="pill">${escapeHtml(order.address)}</span>
              </div>
              <div class="order-actions">${actionButtons(order)}</div>
            </article>
          `
        )
        .join('')
    : '<div class="empty">暂无团长待处理订单</div>';
}

function renderStockAlerts() {
  $('#stockAlerts').innerHTML = state.lowStockProducts.length
    ? state.lowStockProducts
        .map(
          product => `
            <article class="card">
              <h3>${escapeHtml(product.name)}</h3>
              <p>${escapeHtml(supplierName(product.supplierId))}</p>
              <div class="meta">
                <span class="pill red">库存 ${product.stock}${escapeHtml(product.unit)}</span>
                <span class="pill">安全库存 ${product.minStock}${escapeHtml(product.unit)}</span>
              </div>
            </article>
          `
        )
        .join('')
    : '<div class="empty">暂无库存预警</div>';
}

function renderProducts() {
  $('#productCards').innerHTML = state.products.length
    ? state.products
        .map(
          product => `
            <article class="card">
              <h3>${escapeHtml(product.name)}</h3>
              <p>${escapeHtml(supplierName(product.supplierId))} / ${escapeHtml(product.category)}</p>
              <div class="meta">
                <span class="pill green">团购价 ${money(product.salePrice)}</span>
                <span class="pill">采购价 ${money(product.purchasePrice)}</span>
                <span class="pill ${product.stock <= product.minStock ? 'red' : 'blue'}">库存 ${product.stock}${escapeHtml(product.unit)}</span>
              </div>
            </article>
          `
        )
        .join('')
    : '<div class="empty">暂无商品</div>';
}

function actionButtons(order) {
  const action = nextAction[order.status];
  const advance = action ? `<button data-advance="${order.id}" data-role="${action.role}">${action.label}</button>` : '';
  const cancel = order.status === '待供应确认' ? `<button class="secondary" data-cancel="${order.id}">取消订单</button>` : '';
  return `${advance}${cancel}`;
}

function renderOrders() {
  $('#orderList').innerHTML = state.orders.length
    ? state.orders
        .map(
          order => `
            <article class="order-card">
              <div class="order-top">
                <div>
                  <h3>${escapeHtml(order.orderNo)}</h3>
                  <p>${escapeHtml(order.customerName)} / ${escapeHtml(order.customerPhone)}</p>
                  <p>${escapeHtml(order.leaderName)} / ${escapeHtml(order.community)} / ${escapeHtml(order.pickupTime)}</p>
                </div>
                <div class="order-total">${money(order.totalAmount)}</div>
              </div>
              <div class="order-lines">
                ${order.items
                  .map(item => `<span>${escapeHtml(item.productName)} x ${item.quantity}${escapeHtml(item.unit)}，${escapeHtml(item.supplierName)}，${money(item.subtotal)}</span>`)
                  .join('')}
              </div>
              <div class="meta">
                <span class="pill ${statusTone[order.status] || ''}">${escapeHtml(order.status)}</span>
                <span class="pill">${escapeHtml(order.address)}</span>
              </div>
              <div class="order-actions">${actionButtons(order)}</div>
            </article>
          `
        )
        .join('')
    : '<div class="empty">暂无订单</div>';
}

function renderPartners() {
  $('#supplierList').innerHTML = state.suppliers
    .map(
      supplier => `
        <article class="list-item">
          <h3>${escapeHtml(supplier.name)}</h3>
          <p>${escapeHtml(supplier.contactName)} / ${escapeHtml(supplier.phone)} / ${escapeHtml(supplier.category)} / ${escapeHtml(supplier.settlementCycle)}</p>
        </article>
      `
    )
    .join('');

  $('#leaderList').innerHTML = state.leaders
    .map(
      leader => `
        <article class="list-item">
          <h3>${escapeHtml(leader.name)} / ${escapeHtml(leader.community)}</h3>
          <p>${escapeHtml(leader.phone)} / ${escapeHtml(leader.address)}</p>
        </article>
      `
    )
    .join('');
}

function render() {
  renderSelects();
  renderMetrics();
  renderSupplyTasks();
  renderLeaderTasks();
  renderStockAlerts();
  renderProducts();
  renderOrders();
  renderPartners();
}

function addOrderItem() {
  const row = document.createElement('div');
  row.className = 'order-line';
  row.innerHTML = `
    <label>商品
      <select class="order-product" required>${productOptions()}</select>
    </label>
    <label>数量
      <input class="order-quantity" type="number" min="1" step="1" value="1" required />
    </label>
    <button type="button" class="icon-btn" title="删除">×</button>
  `;
  $('.icon-btn', row).addEventListener('click', () => {
    row.remove();
    if (!$all('.order-line').length) {
      addOrderItem();
    }
  });
  $('#orderItems').appendChild(row);
}

function collectOrderItems() {
  return $all('.order-line').map(row => ({
    productId: Number($('.order-product', row).value),
    quantity: Number($('.order-quantity', row).value)
  }));
}

async function submitForm(form, path, extraPayload, successMessage) {
  try {
    const payload = { ...formPayload(form), ...extraPayload };
    const nextState = await request(path, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    form.reset();
    applyState(nextState);
    toast(successMessage);
  } catch (error) {
    toast(error.message);
  }
}

document.addEventListener('click', async event => {
  const tab = event.target.closest('.tab');
  if (tab) {
    $all('.tab').forEach(item => item.classList.toggle('is-active', item === tab));
    $all('.view').forEach(item => item.classList.toggle('is-active', item.id === tab.dataset.view));
    return;
  }

  const advanceButton = event.target.closest('[data-advance]');
  if (advanceButton) {
    try {
      const payload = await request(`/api/orders/${advanceButton.dataset.advance}/advance`, {
        method: 'POST',
        body: JSON.stringify({ role: advanceButton.dataset.role })
      });
      applyState(payload);
      toast('订单状态已推进');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  const cancelButton = event.target.closest('[data-cancel]');
  if (cancelButton) {
    try {
      const payload = await request(`/api/orders/${cancelButton.dataset.cancel}/cancel`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      applyState(payload);
      toast('订单已取消，库存已回补');
    } catch (error) {
      toast(error.message);
    }
  }
});

$('#addOrderItem').addEventListener('click', addOrderItem);

$('#supplierForm').addEventListener('submit', event => {
  event.preventDefault();
  submitForm(event.currentTarget, '/api/suppliers', {}, '供应商已新增');
});

$('#leaderForm').addEventListener('submit', event => {
  event.preventDefault();
  submitForm(event.currentTarget, '/api/leaders', {}, '团长已新增');
});

$('#productForm').addEventListener('submit', event => {
  event.preventDefault();
  submitForm(event.currentTarget, '/api/products', {}, '商品已保存');
});

$('#orderForm').addEventListener('submit', event => {
  event.preventDefault();
  submitForm(event.currentTarget, '/api/orders', { items: collectOrderItems() }, '订单已提交');
  $('#orderItems').innerHTML = '';
  addOrderItem();
});

addOrderItem();
loadData().catch(error => toast(error.message));
