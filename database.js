const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new Database(path.join(__dirname, 'brandland.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT DEFAULT 'admin',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  image TEXT,
  sort_order INTEGER DEFAULT 0,
  visible INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  desc_ar TEXT,
  desc_en TEXT,
  price REAL NOT NULL,
  old_price REAL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  stock INTEGER DEFAULT 0,
  status TEXT DEFAULT 'available',
  featured INTEGER DEFAULT 0,
  visible INTEGER DEFAULT 1,
  images TEXT DEFAULT '[]',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL DEFAULT 'percent',
  value REAL NOT NULL,
  start_date TEXT,
  end_date TEXT,
  usage_limit INTEGER,
  used_count INTEGER DEFAULT 0,
  min_order REAL DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  city TEXT,
  district TEXT,
  national_address TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT,
  district TEXT,
  national_address TEXT,
  subtotal REAL NOT NULL,
  discount REAL DEFAULT 0,
  coupon_code TEXT,
  shipping REAL DEFAULT 0,
  total REAL NOT NULL,
  payment_method TEXT DEFAULT 'cod',
  status TEXT DEFAULT 'new',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  product_image TEXT,
  price REAL NOT NULL,
  qty INTEGER NOT NULL,
  line_total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

const adminCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
if (!adminCount) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (username, password, role) VALUES (?,?,?)')
    .run('admin', hash, 'admin');
  console.log('✅ Admin created → admin / admin123');
}

const catCount = db.prepare('SELECT COUNT(*) c FROM categories').get().c;
if (!catCount) {
  const insCat = db.prepare('INSERT INTO categories (name_ar,name_en,image,sort_order) VALUES (?,?,?,?)');
  insCat.run('الملابس والأزياء','Clothing & Fashion','https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=600&q=80',1);
  insCat.run('الأحذية والحقائب','Shoes & Bags','https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=600&q=80',2);
  insCat.run('الساعات والإكسسوارات','Watches & Accessories','https://images.unsplash.com/photo-1524592094714-0f0654e20314?w=600&q=80',3);
  insCat.run('العطور ومستحضرات التجميل','Perfume & Cosmetics','https://images.unsplash.com/photo-1541643600914-78b084683601?w=600&q=80',4);

  const insProd = db.prepare(`INSERT INTO products
    (name_ar,name_en,desc_ar,desc_en,price,old_price,category_id,stock,featured,images)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  insProd.run('فستان سهرة فاخر','Luxury Evening Dress','فستان سهرة بتصميم راقٍ','Elegant evening dress',850,1200,1,20,1,JSON.stringify(['https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=800&q=85']));
  insProd.run('حقيبة جلدية أنيقة','Elegant Leather Bag','حقيبة يد جلدية فاخرة','Luxury leather handbag',620,null,2,15,1,JSON.stringify(['https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800&q=85']));
  insProd.run('ساعة كلاسيكية','Classic Watch','ساعة فاخرة أوتوماتيكية','Luxury automatic watch',1450,1800,3,10,1,JSON.stringify(['https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&q=85']));
  insProd.run('عطر شرقي فاخر','Luxury Oriental Perfume','عطر شرقي بتوليفة عود','Oriental oud perfume',380,null,4,30,1,JSON.stringify(['https://images.unsplash.com/photo-1541643600914-78b084683601?w=800&q=85']));
  insProd.run('بليزر رجالي','Men Blazer','بليزر رجالي إيطالي','Italian men blazer',740,920,1,12,0,JSON.stringify(['https://images.unsplash.com/photo-1594938298603-c8148c4dae35?w=800&q=85']));
  insProd.run('حذاء رياضي فاخر','Luxury Sneakers','حذاء رياضي عصري','Modern luxury sneakers',490,650,2,25,0,JSON.stringify(['https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=800&q=85']));
  insProd.run('سوار ذهبي','Gold Bracelet','سوار ذهبي فاخر','Elegant gold bracelet',920,null,3,8,0,JSON.stringify(['https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?w=800&q=85']));
  insProd.run('مجموعة عطور','Perfume Set','مجموعة عطور 3 قطع','3-piece perfume set',540,720,4,18,0,JSON.stringify(['https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=800&q=85']));
}

const defaults = {
  store_name:'BRAND LAND',
  store_logo:'BL',
  whatsapp:'966500000000',
  instagram:'',twitter:'',facebook:'',
  currency:'SAR',
  shipping_default:'0',
  shipping_cities:JSON.stringify({ 'الرياض':0,'جدة':25,'مكة':30,'المدينة':30,'الدمام':25,'الخبر':25 }),
  payment_methods:JSON.stringify(['cod','card','applepay','transfer']),
  return_policy:'يمكن الاستبدال أو الاسترجاع خلال 14 يومًا من تاريخ الاستلام.'
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
for (const [k,v] of Object.entries(defaults)) insSetting.run(k, String(v));

module.exports = db;
