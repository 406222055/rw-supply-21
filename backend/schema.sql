CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  contact_name VARCHAR(40) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  category VARCHAR(40) NOT NULL,
  settlement_cycle VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL,
  name VARCHAR(100) NOT NULL,
  category VARCHAR(40) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  purchase_price DECIMAL(10,2) NOT NULL,
  sale_price DECIMAL(10,2) NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_products_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  CONSTRAINT ck_products_price CHECK (purchase_price >= 0 AND sale_price >= 0),
  CONSTRAINT ck_products_stock CHECK (stock >= 0 AND min_stock >= 0)
);

CREATE INDEX idx_products_supplier_id ON products(supplier_id);
CREATE INDEX idx_products_status ON products(status);

CREATE TABLE leaders (
  id INTEGER PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  community VARCHAR(80) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  address VARCHAR(160) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  order_no VARCHAR(32) NOT NULL UNIQUE,
  leader_id INTEGER NOT NULL,
  customer_name VARCHAR(40) NOT NULL,
  customer_phone VARCHAR(30) NOT NULL,
  pickup_time VARCHAR(40) NOT NULL,
  status VARCHAR(30) NOT NULL,
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_leader FOREIGN KEY (leader_id) REFERENCES leaders(id)
);

CREATE INDEX idx_orders_leader_id ON orders(leader_id);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_created_at ON orders(created_at);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  supplier_id INTEGER NOT NULL,
  product_name VARCHAR(100) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  subtotal DECIMAL(10,2) NOT NULL,
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_order_items_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  CONSTRAINT ck_order_items_quantity CHECK (quantity > 0)
);

CREATE INDEX idx_order_items_order_id ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);
CREATE INDEX idx_order_items_supplier_id ON order_items(supplier_id);

CREATE TABLE order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL,
  role VARCHAR(30) NOT NULL,
  action VARCHAR(80) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_order_events_order FOREIGN KEY (order_id) REFERENCES orders(id)
);

INSERT INTO suppliers (id, name, contact_name, phone, category, settlement_cycle, status) VALUES
(1, '青禾生鲜供应社', '李晓梅', '13800010001', '蔬果', '周结', 'active'),
(2, '城南冷链仓', '周健', '13800010002', '肉禽蛋奶', '半月结', 'active');

INSERT INTO products (id, supplier_id, name, category, unit, purchase_price, sale_price, stock, min_stock, status) VALUES
(1, 1, '高山番茄', '蔬菜', '斤', 3.20, 4.90, 180, 40, 'active'),
(2, 1, '脆甜苹果', '水果', '斤', 5.40, 7.50, 120, 30, 'active'),
(3, 2, '鲜鸡蛋', '蛋品', '板', 16.00, 22.00, 36, 20, 'active');

INSERT INTO leaders (id, name, community, phone, address, status) VALUES
(1, '王芳', '锦华苑', '13900020001', '锦华苑 3 号门团点', 'active'),
(2, '陈强', '河畔家园', '13900020002', '河畔家园南门物业旁', 'active');
