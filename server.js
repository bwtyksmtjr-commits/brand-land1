const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'brandland-super-secret-change-me';

// ============ UPLOAD DIR ============
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req,file,cb)=>cb(null, uploadDir),
  filename: (req,file,cb)=>{
    const ext = path.extname(file.originalname);
    cb(null, crypto.randomBytes(8).toString('hex') + ext);
  }
});
const upload = multer({
  storage,
  limits:{ fileSize: 5*1024*1024 },
  fileFilter:(req,file,cb)=>{
    const ok = /image\/(jpeg|png|jpg|webp|gif)/.test(file.mimetype);
    cb(ok ? null : new Error('نوع الملف غير مدعوم'), ok);
  }
});

// ============ MIDDLEWARE ============
app.use(express.json({ limit:'10mb' }));
app.use(express.urlencoded({ extended:true }));
app.use(cookieParser());
app.use('/uploads', express.static(uploadDir));
app.use(express.static(path.join(__dirname, 'public')));

// ============ AUTH MIDDLEWARE ============
function auth(req,res,next){
  const token = req.cookies.token || (req.headers.authorization||'').replace('Bearer ','');
  if (!token) return res.status(401).json({ error:'Unauthorized' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch { res.status(401).json({ error:'Invalid token' }); }
}

// ============ AUTH ROUTES ============
app.post('/api/auth/login', (req,res)=>{
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error:'بيانات الدخول غير صحيحة' });

  const token = jwt.sign({ id:user.id, username:user.username, role:user.role }, JWT_SECRET, { expiresIn:'7d' });
  res.cookie('token', token, { httpOnly:true, sameSite:'lax', maxAge:7*24*3600*1000 });
  res.json({ ok:true, user:{ id:user.id, username:user.username } });
});

app.post('/api/auth/logout', (req,res)=>{ res.clearCookie('token'); res.json({ ok:true }); });
app.get('/api/auth/me', auth, (req,res)=>res.json({ user:req.user }));

// ============ CATEGORIES ============
app.get('/api/categories', (req,res)=>{
  const all = req.query.all === '1';
  const rows = db.prepare(`SELECT * FROM categories ${all?'':'WHERE visible=1'} ORDER BY sort_order, id`).all();
  res.json(rows);
});

app.post('/api/categories', auth, upload.single('image'), (req,res)=>{
  const { name_ar, name_en, sort_order } = req.body;
  const image = req.file ? `/uploads/${req.file.filename}` : req.body.image || '';
  const r = db.prepare('INSERT INTO categories (name_ar,name_en,image,sort_order) VALUES (?,?,?,?)')
    .run(name_ar, name_en, image, sort_order||0);
  res.json(db.prepare('SELECT * FROM categories WHERE id=?').get(r.lastInsertRowid));
});

app.put('/api/categories/:id', auth, upload.single('image'), (req,res)=>{
  const { name_ar, name_en, sort_order, visible } = req.body;
  const cur = db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id);
  if (!cur) return res.status(404).json({error:'not found'});
  const image = req.file ? `/uploads/${req.file.filename}` : (req.body.image || cur.image);
  db.prepare('UPDATE categories SET name_ar=?,name_en=?,image=?,sort_order=?,visible=? WHERE id=?')
    .run(name_ar??cur.name_ar, name_en??cur.name_en, image, sort_order??cur.sort_order, visible??cur.visible, req.params.id);
  res.json(db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id));
});

app.delete('/api/categories/:id', auth, (req,res)=>{
  db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);
  res.json({ ok:true });
});

// ============ PRODUCTS ============
app.get('/api/products', (req,res)=>{
  const { category, q, all } = req.query;
  let sql = 'SELECT * FROM products WHERE 1=1';
  const params = [];
  if (all !== '1') sql += ' AND visible=1';
  if (category) { sql += ' AND category_id=?'; params.push(category); }
  if (q) { sql += ' AND (name_ar LIKE ? OR name_en LIKE ?)'; params.push(`%${q}%`,`%${q}%`); }
  sql += ' ORDER BY id DESC';
  const rows = db.prepare(sql).all(...params).map(p=>({ ...p, images:JSON.parse(p.images||'[]') }));
  res.json(rows);
});

app.get('/api/products/:id', (req,res)=>{
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({error:'not found'});
  p.images = JSON.parse(p.images||'[]');
  res.json(p);
});

app.post('/api/products', auth, upload.array('images', 6), (req,res)=>{
  const b = req.body;
  let imgs = [];
  if (b.images) { try { imgs = JSON.parse(b.images); } catch{} }
  if (req.files?.length) imgs.push(...req.files.map(f=>`/uploads/${f.filename}`));

  const r = db.prepare(`INSERT INTO products
    (name_ar,name_en,desc_ar,desc_en,price,old_price,category_id,stock,status,featured,visible,images)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    b.name_ar, b.name_en, b.desc_ar||'', b.desc_en||'',
    Number(b.price), b.old_price?Number(b.old_price):null,
    b.category_id?Number(b.category_id):null,
    Number(b.stock||0), b.status||'available',
    b.featured==='1'||b.featured===1?1:0,
    b.visible==='0'?0:1,
    JSON.stringify(imgs)
  );
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(r.lastInsertRowid);
  p.images = JSON.parse(p.images);
  res.json(p);
});

app.put('/api/products/:id', auth, upload.array('images', 6), (req,res)=>{
  const cur = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!cur) return res.status(404).json({error:'not found'});
  const b = req.body;
  let imgs = JSON.parse(cur.images||'[]');
  if (b.images) { try { imgs = JSON.parse(b.images); } catch{} }
  if (req.files?.length) imgs.push(...req.files.map(f=>`/uploads/${f.filename}`));

  db.prepare(`UPDATE products SET
    name_ar=?,name_en=?,desc_ar=?,desc_en=?,price=?,old_price=?,
    category_id=?,stock=?,status=?,featured=?,visible=?,images=? WHERE id=?`).run(
    b.name_ar??cur.name_ar, b.name_en??cur.name_en,
    b.desc_ar??cur.desc_ar, b.desc_en??cur.desc_en,
    b.price?Number(b.price):cur.price,
    b.old_price!==undefined?(b.old_price?Number(b.old_price):null):cur.old_price,
    b.category_id!==undefined?(b.category_id?Number(b.category_id):null):cur.category_id,
    b.stock!==undefined?Number(b.stock):cur.stock,
    b.status??cur.status,
    b.featured!==undefined?(b.featured==='1'||b.featured===1?1:0):cur.featured,
    b.visible!==undefined?(b.visible==='0'?0:1):cur.visible,
    JSON.stringify(imgs),
    req.params.id
  );
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  p.images = JSON.parse(p.images);
  res.json(p);
});

app.delete('/api/products/:id', auth, (req,res)=>{
  db.prepare('DELETE FROM products WHERE id=?').run(req.params.id);
  res.json({ ok:true });
});

// ============ COUPONS ============
app.get('/api/coupons', auth, (req,res)=>{
  res.json(db.prepare('SELECT * FROM coupons ORDER BY id DESC').all());
});

app.post('/api/coupons', auth, (req,res)=>{
  const b = req.body;
  try {
    const r = db.prepare(`INSERT INTO coupons
      (code,type,value,start_date,end_date,usage_limit,min_order,active)
      VALUES (?,?,?,?,?,?,?,?)`).run(
      b.code.toUpperCase(), b.type, Number(b.value),
      b.start_date||null, b.end_date||null,
      b.usage_limit?Number(b.usage_limit):null,
      Number(b.min_order||0), b.active?1:1
    );
    res.json(db.prepare('SELECT * FROM coupons WHERE id=?').get(r.lastInsertRowid));
  } catch(e){ res.status(400).json({error:'الكود مستخدم مسبقًا'}); }
});

app.put('/api/coupons/:id', auth, (req,res)=>{
  const b = req.body;
  db.prepare(`UPDATE coupons SET code=?,type=?,value=?,start_date=?,end_date=?,
    usage_limit=?,min_order=?,active=? WHERE id=?`).run(
    b.code.toUpperCase(), b.type, Number(b.value),
    b.start_date||null, b.end_date||null,
    b.usage_limit?Number(b.usage_limit):null,
    Number(b.min_order||0), b.active?1:0, req.params.id
  );
  res.json(db.prepare('SELECT * FROM coupons WHERE id=?').get(req.params.id));
});

app.delete('/api/coupons/:id', auth, (req,res)=>{
  db.prepare('DELETE FROM coupons WHERE id=?').run(req.params.id);
  res.json({ ok:true });
});

// ============ VALIDATE COUPON (public) ============
app.post('/api/coupons/validate', (req,res)=>{
  const { code, subtotal } = req.body;
  const c = db.prepare('SELECT * FROM coupons WHERE code=? AND active=1').get((code||'').toUpperCase());
  if (!c) return res.status(400).json({ error:'كود غير صالح' });
  const now = new Date();
  if (c.start_date && new Date(c.start_date) > now) return res.status(400).json({ error:'لم يبدأ الكود بعد' });
  if (c.end_date && new Date(c.end_date) < now) return res.status(400).json({ error:'انتهت صلاحية الكود' });
  if (c.usage_limit && c.used_count >= c.usage_limit) return res.status(400).json({ error:'انتهت مرات استخدام الكود' });
  if (subtotal < c.min_order) return res.status(400).json({ error:`الحد الأدنى للطلب ${c.min_order}` });

  const discount = c.type==='percent' ? subtotal * c.value/100 : c.value;
  res.json({ ok:true, code:c.code, discount:Number(discount.toFixed(2)), type:c.type, value:c.value });
});

// ============ ORDERS ============
app.post('/api/orders', (req,res)=>{
  const { customer, items, coupon_code, payment_method } = req.body;
  if (!customer?.name || !customer?.phone || !items?.length)
    return res.status(400).json({ error:'بيانات ناقصة' });

  // التحقق من الأسعار والمخزون من الخادم (أمان)
  const validItems = [];
  let subtotal = 0;
  for (const it of items) {
    const p = db.prepare('SELECT * FROM products WHERE id=? AND visible=1').get(it.id);
    if (!p) return res.status(400).json({ error:`منتج ${it.id} غير متوفر` });
    if (p.stock < it.qty) return res.status(400).json({ error:`الكمية غير كافية للمنتج ${p.name_ar}` });
    const price = p.price;
    const imgs = JSON.parse(p.images||'[]');
    validItems.push({
      product_id:p.id, product_name:p.name_ar,
      product_image:imgs[0]||null,
      price, qty:it.qty, line_total:price*it.qty
    });
    subtotal += price*it.qty;
  }

  // كوبون
  let discount = 0, appliedCode = null;
  if (coupon_code) {
    const c = db.prepare('SELECT * FROM coupons WHERE code=? AND active=1').get(coupon_code.toUpperCase());
    if (c) {
      const now = new Date();
      const valid = (!c.start_date||new Date(c.start_date)<=now) &&
                    (!c.end_date||new Date(c.end_date)>=now) &&
                    (!c.usage_limit||c.used_count<c.usage_limit) &&
                    subtotal >= c.min_order;
      if (valid) {
        discount = c.type==='percent' ? subtotal*c.value/100 : c.value;
        discount = Math.min(discount, subtotal);
        appliedCode = c.code;
        db.prepare('UPDATE coupons SET used_count=used_count+1 WHERE id=?').run(c.id);
      }
    }
  }

  // شحن حسب المدينة
  const cityShip = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='shipping_cities'").get()?.value||'{}');
  const shipping = cityShip[customer.city] ?? 0;

  const total = Number((subtotal - discount + shipping).toFixed(2));

  // upsert عميل
  let cust = db.prepare('SELECT * FROM customers WHERE phone=?').get(customer.phone);
  if (!cust) {
    const r = db.prepare('INSERT INTO customers (name,phone,city,district,national_address) VALUES (?,?,?,?,?)')
      .run(customer.name, customer.phone, customer.city||'', customer.district||'', customer.national_address||'');
    cust = { id:r.lastInsertRowid };
  } else {
    db.prepare('UPDATE customers SET name=?,city=?,district=?,national_address=? WHERE id=?')
      .run(customer.name, customer.city||'', customer.district||'', customer.national_address||'', cust.id);
  }

  const orderIns = db.prepare(`INSERT INTO orders
    (customer_id,customer_name,phone,city,district,national_address,
    subtotal,discount,coupon_code,shipping,total,payment_method,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    cust.id, customer.name, customer.phone, customer.city||'', customer.district||'',
    customer.national_address||'', subtotal, discount, appliedCode, shipping, total,
    payment_method||'cod', 'new'
  );

  const itemIns = db.prepare(`INSERT INTO order_items
    (order_id,product_id,product_name,product_image,price,qty,line_total)
    VALUES (?,?,?,?,?,?,?)`);
  for (const it of validItems) {
    itemIns.run(orderIns.lastInsertRowid, it.product_id, it.product_name,
      it.product_image, it.price, it.qty, it.line_total);
    db.prepare('UPDATE products SET stock=stock-? WHERE id=?').run(it.qty, it.product_id);
  }

  res.json({ ok:true, order_id:orderIns.lastInsertRowid, total });
});

// تتبع الطلب (عميل)
app.get('/api/orders/track', (req,res)=>{
  const { id, phone } = req.query;
  const o = db.prepare('SELECT * FROM orders WHERE id=? AND phone=?').get(id, phone);
  if (!o) return res.status(404).json({ error:'الطلب غير موجود' });
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
  res.json(o);
});

// كل الطلبات (admin)
app.get('/api/orders', auth, (req,res)=>{
  const rows = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  rows.forEach(o=>o.items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id));
  res.json(rows);
});

app.get('/api/orders/:id', auth, (req,res)=>{
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({error:'not found'});
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
  res.json(o);
});

app.put('/api/orders/:id/status', auth, (req,res)=>{
  const { status } = req.body;
  db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, req.params.id);
  res.json({ ok:true });
});

// ============ CUSTOMERS ============
app.get('/api/customers', auth, (req,res)=>{
  const rows = db.prepare(`
    SELECT c.*, 
      (SELECT COUNT(*) FROM orders WHERE customer_id=c.id) as orders_count,
      (SELECT COALESCE(SUM(total),0) FROM orders WHERE customer_id=c.id) as total_spent
    FROM customers c ORDER BY c.id DESC`).all();
  res.json(rows);
});

app.get('/api/customers/:id', auth, (req,res)=>{
  const c = db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id);
  if (!c) return res.status(404).json({error:'not found'});
  c.orders = db.prepare('SELECT * FROM orders WHERE customer_id=? ORDER BY id DESC').all(c.id);
  res.json(c);
});

// ============ STATS ============
app.get('/api/stats', auth, (req,res)=>{
  const s = {
    total_orders: db.prepare('SELECT COUNT(*) c FROM orders').get().c,
    total_sales: db.prepare('SELECT COALESCE(SUM(total),0) s FROM orders WHERE status!="cancelled"').get().s,
    new_orders: db.prepare("SELECT COUNT(*) c FROM orders WHERE status='new'").get().c,
    preparing: db.prepare("SELECT COUNT(*) c FROM orders WHERE status='preparing'").get().c,
    completed: db.prepare("SELECT COUNT(*) c FROM orders WHERE status='delivered'").get().c,
    cancelled: db.prepare("SELECT COUNT(*) c FROM orders WHERE status='cancelled'").get().c,
    products: db.prepare('SELECT COUNT(*) c FROM products').get().c,
    categories: db.prepare('SELECT COUNT(*) c FROM categories').get().c,
    customers: db.prepare('SELECT COUNT(*) c FROM customers').get().c,
  };
  s.recent = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 8').all();
  res.json(s);
});

// ============ SETTINGS ============
app.get('/api/settings', (req,res)=>{
  const rows = db.prepare('SELECT * FROM settings').all();
  const obj = {};
  rows.forEach(r=>obj[r.key] = r.value);
  res.json(obj);
});

app.put('/api/settings', auth, (req,res)=>{
  const upd = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k,v] of Object.entries(req.body)) upd.run(k, String(v));
  res.json({ ok:true });
});

// ============ SPA FALLBACKS ============
app.get('/admin', (req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));
app.get('/', (req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));

app.listen(PORT, ()=>console.log(`🚀 BRAND LAND running → http://localhost:${PORT}`));
