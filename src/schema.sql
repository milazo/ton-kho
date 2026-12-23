CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value);
--;;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','kho','sale','xem')), code_hash TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1);
--;;
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
--;;
CREATE TABLE IF NOT EXISTS login_fails(ip TEXT NOT NULL, at INTEGER NOT NULL);
--;;
CREATE INDEX IF NOT EXISTS login_fails_at ON login_fails(at);
--;;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'cái', min_stock REAL NOT NULL DEFAULT 0, stock REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
--;;
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, customer TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','done','cancelled')), user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER, closed_by INTEGER);
--;;
CREATE TABLE IF NOT EXISTS order_sales(order_id INTEGER PRIMARY KEY, sale TEXT NOT NULL);
--;;
CREATE INDEX IF NOT EXISTS orders_status ON orders(status, closed_at);
--;;
CREATE TABLE IF NOT EXISTS order_items(order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, qty REAL NOT NULL CHECK(qty>0), PRIMARY KEY(order_id, product_id)) WITHOUT ROWID;
--;;
CREATE INDEX IF NOT EXISTS items_product ON order_items(product_id);
--;;
CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, type TEXT NOT NULL, delta REAL NOT NULL, after REAL, note TEXT NOT NULL DEFAULT '', user_id INTEGER, order_id INTEGER, at INTEGER NOT NULL);
--;;
CREATE VIEW IF NOT EXISTS stock_view AS SELECT p.*, r.reserved, ROUND(p.stock-r.reserved,3) AS available FROM (SELECT p1.id AS pid, ROUND(COALESCE((SELECT SUM(i.qty) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=p1.id AND o.status='open'),0),3) AS reserved FROM products p1) r JOIN products p ON p.id=r.pid;
--;;
CREATE TRIGGER IF NOT EXISTS movement_applies AFTER INSERT ON movements BEGIN
  -- Tồn âm chỉ có thể đến từ file Excel hoặc kiểm kê, không do xuất kho
  SELECT RAISE(ABORT,'stock_not_negative') WHERE NEW.type IN('out','order') AND (SELECT ROUND(stock+NEW.delta,3) FROM products WHERE id=NEW.product_id)<0;
  UPDATE products SET stock=ROUND(stock+NEW.delta,3) WHERE id=NEW.product_id;
  UPDATE movements SET after=(SELECT stock FROM products WHERE id=NEW.product_id) WHERE id=NEW.id;
END;
--;;
CREATE TRIGGER IF NOT EXISTS order_ships AFTER UPDATE OF status ON orders WHEN OLD.status='open' AND NEW.status='done' BEGIN
  INSERT INTO movements(product_id,type,delta,note,user_id,order_id,at) SELECT product_id,'order',-qty,NEW.customer,NEW.closed_by,NEW.id,NEW.closed_at FROM order_items WHERE order_id=NEW.id;
END;
--;;
CREATE TRIGGER IF NOT EXISTS no_oversell BEFORE INSERT ON order_items WHEN (SELECT value FROM settings WHERE key='oversell')=0 AND (SELECT available FROM stock_view WHERE id=NEW.product_id)<NEW.qty BEGIN
  SELECT RAISE(ABORT,'OVERSELL');
END;
--;;
INSERT OR IGNORE INTO settings VALUES('rev',1),('oversell',0),('pepper',lower(hex(randomblob(32))));
