const express = require('express');
const cors = require('cors');
const path = require('path');
const { Pool } = require('pg');
const { parse: parseDBUrl } = require('pg-connection-string');

// Build pool config from DATABASE_URL (preferred) or individual env vars
function getDatabaseConfig() {
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    const parsed = parseDBUrl(dbUrl);
    return {
      host: parsed.host || undefined,
      port: parsed.port ? parseInt(parsed.port) : undefined,
      database: parsed.database || undefined,
      user: parsed.user || undefined,
      password: parsed.password || undefined,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000
    };
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'school_library',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    connectionTimeoutMillis: 5000
  };
}
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'school-library-secret-2026';

// Database connection pool
const pool = new Pool(getDatabaseConfig());

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'frontend')));

// Database initialization — create schema, then wipe all data for a clean start
const initDB = async () => {
  try {
    // 1. Create all tables if they don't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS admins (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        full_name VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS books (
        id SERIAL PRIMARY KEY,
        book_code VARCHAR(50) UNIQUE NOT NULL,
        title VARCHAR(255) NOT NULL,
        author VARCHAR(255) NOT NULL,
        isbn VARCHAR(20),
        genre VARCHAR(100),
        total_copies INTEGER DEFAULT 1,
        available_copies INTEGER DEFAULT 1,
        shelf_location VARCHAR(50),
        daily_rental_price DECIMAL(10,2) DEFAULT 0,
        added_by VARCHAR(100),
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS members (
        id SERIAL PRIMARY KEY,
        student_id VARCHAR(50) UNIQUE NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        grade_class VARCHAR(50),
        email VARCHAR(255),
        phone VARCHAR(20),
        status VARCHAR(20) DEFAULT 'active',
        registration_date DATE DEFAULT CURRENT_DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transactions (
        id SERIAL PRIMARY KEY,
        transaction_type VARCHAR(20) NOT NULL,
        book_id INTEGER REFERENCES books(id),
        member_id INTEGER REFERENCES members(id),
        user_id INTEGER,
        issue_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        due_date TIMESTAMP NOT NULL,
        return_date TIMESTAMP,
        status VARCHAR(20) DEFAULT 'active',
        rental_price_per_day DECIMAL(10,2) DEFAULT 0,
        total_rental_cost DECIMAL(10,2) DEFAULT 0,
        fine_amount DECIMAL(10,2) DEFAULT 0,
        fine_paid BOOLEAN DEFAULT FALSE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        action_type VARCHAR(50) NOT NULL,
        entity_type VARCHAR(50),
        entity_id INTEGER,
        user_id INTEGER,
        admin_id INTEGER,
        description TEXT,
        details JSONB,
        ip_address VARCHAR(45),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS fines (
        id SERIAL PRIMARY KEY,
        transaction_id INTEGER REFERENCES transactions(id),
        member_id INTEGER REFERENCES members(id),
        amount DECIMAL(10,2) NOT NULL,
        reason VARCHAR(255),
        days_overdue INTEGER DEFAULT 0,
        status VARCHAR(20) DEFAULT 'pending',
        paid_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 2. Wipe all data for a clean start
    await pool.query(`
      TRUNCATE activity_logs, fines, transactions, members, books, admins
      RESTART IDENTITY
    `);

    // 3. Re-seed default admin
    const hashedPassword = await bcrypt.hash('alan@2020', 10);
    await pool.query(
      'INSERT INTO admins (username, password, email, full_name) VALUES ($1, $2, $3, $4)',
      ['marcel', hashedPassword, 'marcel@school.edu', 'Marcel Administrator']
    );

    console.log('Database ready — all data cleared, admin re-seeded.');
    useDatabase = true;
  } catch (error) {
    console.log('⚠️ Database not available — using in-memory mode.');
    console.error(error.message);
    useDatabase = false;
    wizzInMemory();
  }
};

// In-memory data — always kept clean on startup
let inMemoryData = {
  admins: [
    { id: 1, username: 'marcel', password: 'alan@2020', email: 'marcel@school.edu', full_name: 'Marcel Administrator' }
  ],
  books: [],
  members: [],
  transactions: [],
  activityLogs: [],
  fines: []
};

let useDatabase = true;
let nextBookId = 7;
let nextMemberId = 4;
let nextTransactionId = 1;
let nextFineId = 1;
let nextLogId = 1;
// Per-grade in-memory counters for student ID sequences: { "G1": 1, "G2": 3, ... }
let nextMemberIdByGrade = {};

// Wipe all in-memory data and reset all counters
function wizzInMemory() {
  inMemoryData.books = [];
  inMemoryData.members = [];
  inMemoryData.transactions = [];
  inMemoryData.activityLogs = [];
  inMemoryData.fines = [];
  // Keep default admin (id 1) only
  inMemoryData.admins = [
    { id: 1, username: 'marcel', password: 'alan@2020', email: 'marcel@school.edu', full_name: 'Marcel Administrator' }
  ];
  // Reset all ID counters
  nextBookId = 7;
  nextMemberId = 4;
  nextTransactionId = 1;
  nextFineId = 1;
  nextLogId = 1;
  nextMemberIdByGrade = {};
}

// Auth middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
};

// Log activity helper
const logActivity = async (actionType, entityType, entityId, description, details = {}, userId = null, adminId = null) => {
  const log = {
    action_type: actionType,
    entity_type: entityType,
    entity_id: entityId,
    user_id: userId,
    admin_id: adminId,
    description: description,
    details: JSON.stringify(details),
    ip_address: '127.0.0.1',
    created_at: new Date().toISOString()
  };

  if (useDatabase) {
    try {
      await pool.query(`
        INSERT INTO activity_logs (action_type, entity_type, entity_id, user_id, admin_id, description, details, ip_address)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [log.action_type, log.entity_type, log.entity_id, log.user_id, log.admin_id, log.description, JSON.stringify(details), log.ip_address]);
    } catch (e) { /* ignore log errors */ }
  } else {
    inMemoryData.activityLogs.push({ ...log, id: nextLogId++ });
  }
};

// Generate unique book code
const generateBookCode = async () => {
  const prefix = 'BK-';
  if (useDatabase) {
    const result = await pool.query('SELECT MAX(CAST(SUBSTRING(book_code FROM 4) AS INTEGER)) as max_code FROM books');
    const maxCode = result.rows[0].max_code || 1000;
    return prefix + (maxCode + 1);
  } else {
    return prefix + (nextBookId + 1000);
  }
};

// Generate grade key from grade_class (e.g. "Grade 1" -> "G1")
const gradeKey = (gradeClass) => {
  if (!gradeClass) return 'GEN';
  const num = gradeClass.replace(/\D/g, '').trim();
  return num ? 'G' + num : 'GEN';
};

// Grade-aware next sequential number within a grade
const nextSeqForGrade = async (gKey) => {
  if (useDatabase) {
    const result = await pool.query(
      "SELECT MAX(CAST(SUBSTRING(student_id FROM '\\d+$') AS INTEGER)) as max_seq FROM members WHERE student_id LIKE $1",
      [gKey + '-%']
    );
    return (result.rows[0].max_seq || 0) + 1;
  }
  const next = (nextMemberIdByGrade[gKey] || 0) + 1;
  nextMemberIdByGrade[gKey] = next;
  return next;
};

// Generate unique student ID per grade (e.g. "G1-001", "G2-001")
const generateStudentId = async (gradeClass = null) => {
  const gKey = gradeKey(gradeClass);
  const seq = await nextSeqForGrade(gKey);
  return gKey + '-' + String(seq).padStart(3, '0');
};

// Parse grade key back to display label (e.g. "G1" -> "Grade 1")
const gradeLabel = (gKey) => {
  if (gKey === 'GEN') return 'General';
  const num = gKey.replace(/\D/g, '').trim();
  return num ? 'Grade ' + num : gKey;
};

// Calculate fine for overdue books (10 RWF per day)
const FINE_PER_DAY = 10;

const calculateFine = (dueDate, returnDate = new Date()) => {
  const due = new Date(dueDate);
  const returned = new Date(returnDate);
  const diffTime = returned - due;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  
  if (diffDays > 0) {
    return { daysOverdue: diffDays, fineAmount: diffDays * FINE_PER_DAY };
  }
  return { daysOverdue: 0, fineAmount: 0 };
};

// ==================== AUTH ROUTES ====================

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    let admin;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM admins WHERE username = $1', [username]);
      admin = result.rows[0];
    } else {
      admin = inMemoryData.admins.find(a => a.username === username);
    }
    
    if (!admin) return res.status(401).json({ error: 'Invalid credentials' });
    
    let validPassword = false;
    if (useDatabase) {
      validPassword = await bcrypt.compare(password, admin.password);
    } else {
      validPassword = password === admin.password;
    }
    
    if (!validPassword) return res.status(401).json({ error: 'Invalid credentials' });
    
    const token = jwt.sign(
      { id: admin.id, username: admin.username, role: 'admin', email: admin.email },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    
    await logActivity('login', 'admin', admin.id, `Admin ${admin.username} logged in`, {}, null, admin.id);
    
    res.json({
      token,
      user: { id: admin.id, username: admin.username, email: admin.email, role: 'admin', full_name: admin.full_name }
    });
  } catch (error) {
    res.status(500).json({ error: 'Login failed' });
  }
});

// ==================== BOOK ROUTES ====================

// Get all books with filters
app.get('/api/books', async (req, res) => {
  const { status, genre, search } = req.query;
  try {
    let books;
    if (useDatabase) {
      let query = 'SELECT * FROM books WHERE 1=1';
      const params = [];
      let paramCount = 0;

      if (status) {
        paramCount++;
        query += ` AND CASE 
          WHEN $${paramCount} = 'available' THEN available_copies > 0
          WHEN $${paramCount} = 'borrowed' THEN available_copies < total_copies
          WHEN $${paramCount} = 'out_of_stock' THEN available_copies = 0
          ELSE TRUE
        END`;
        params.push(status);
      }

      if (genre) {
        paramCount++;
        query += ` AND genre = $${paramCount}`;
        params.push(genre);
      }

      if (search) {
        paramCount++;
        query += ` AND (title ILIKE $${paramCount} OR author ILIKE $${paramCount} OR isbn ILIKE $${paramCount} OR book_code ILIKE $${paramCount})`;
        params.push(`%${search}%`);
      }

      query += ' ORDER BY title';
      const result = await pool.query(query, params);
      books = result.rows;
    } else {
      books = inMemoryData.books.filter(book => {
        if (status === 'available' && book.available_copies <= 0) return false;
        if (status === 'borrowed' && book.available_copies === book.total_copies) return false;
        if (status === 'out_of_stock' && book.available_copies > 0) return false;
        if (genre && book.genre !== genre) return false;
        if (search) {
          const searchLower = search.toLowerCase();
          return book.title.toLowerCase().includes(searchLower) || 
                 book.author.toLowerCase().includes(searchLower) ||
                 (book.isbn && book.isbn.includes(search)) ||
                 book.book_code.toLowerCase().includes(searchLower);
        }
        return true;
      });
    }
    res.json(books);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch books' });
  }
});

// Get single book details with transaction history
app.get('/api/books/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    let book;
    let transactions = [];
    
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM books WHERE id = $1', [id]);
      book = result.rows[0];
      if (!book) return res.status(404).json({ error: 'Book not found' });
      
      const transResult = await pool.query(`
        SELECT t.*, m.full_name as member_name, m.student_id
        FROM transactions t
        LEFT JOIN members m ON t.member_id = m.id
        WHERE t.book_id = $1
        ORDER BY t.issue_date DESC
      `, [id]);
      transactions = transResult.rows;
    } else {
      book = inMemoryData.books.find(b => b.id === parseInt(id));
      if (!book) return res.status(404).json({ error: 'Book not found' });
      transactions = inMemoryData.transactions.filter(t => t.book_id === parseInt(id));
    }
    
    res.json({ book, transactions });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch book details' });
  }
});

// Add new book
app.post('/api/books', authenticateToken, async (req, res) => {
  const { title, author, isbn, genre, total_copies = 1, shelf_location, daily_rental_price = 0, book_code } = req.body;
  const adminName = req.user.username;
  
  try {
    const code = book_code || await generateBookCode();
    let newBook;
    
    if (useDatabase) {
      const result = await pool.query(`
        INSERT INTO books (book_code, title, author, isbn, genre, total_copies, available_copies, shelf_location, daily_rental_price, added_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *
      `, [code, title, author, isbn, genre, total_copies, total_copies, shelf_location, daily_rental_price, adminName]);
      newBook = result.rows[0];
    } else {
      newBook = {
        id: nextBookId++,
        book_code: code,
        title, author, isbn, genre,
        total_copies, available_copies: total_copies,
        shelf_location: shelf_location || '',
        daily_rental_price: parseFloat(daily_rental_price) || 0,
        added_by: adminName,
        added_at: new Date().toISOString()
      };
      inMemoryData.books.push(newBook);
    }
    
    await logActivity('create', 'book', newBook.id, `Added new book: ${title}`, { book_code: code, title, author }, null, req.user.id);
    
    res.json(newBook);
  } catch (error) {
    res.status(400).json({ error: 'Failed to add book - ' + error.message });
  }
});

// Update book
app.put('/api/books/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { title, author, isbn, genre, total_copies, shelf_location, daily_rental_price } = req.body;
  
  try {
    let updatedBook;
    
    if (useDatabase) {
      // Check for active loans
      const activeLoans = await pool.query('SELECT COUNT(*) FROM transactions WHERE book_id = $1 AND status = $2', [id, 'active']);
      if (parseInt(activeLoans.rows[0].count) > 0 && total_copies !== undefined) {
        return res.status(400).json({ error: 'Cannot change total copies while there are active loans' });
      }
      
      const result = await pool.query(`
        UPDATE books SET 
          title = COALESCE($1, title),
          author = COALESCE($2, author),
          isbn = COALESCE($3, isbn),
          genre = COALESCE($4, genre),
          shelf_location = COALESCE($5, shelf_location),
          daily_rental_price = COALESCE($6, daily_rental_price),
          total_copies = COALESCE($7, total_copies),
          available_copies = CASE 
            WHEN $7 IS NOT NULL THEN $7 - ($8 - available_copies)
            ELSE available_copies
          END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $9
        RETURNING *
      `, [title, author, isbn, genre, shelf_location, daily_rental_price, total_copies, parseInt(id)]);
      
      if (result.rows.length === 0) return res.status(404).json({ error: 'Book not found' });
      updatedBook = result.rows[0];
    } else {
      const idx = inMemoryData.books.findIndex(b => b.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Book not found' });
      
      const book = inMemoryData.books[idx];
      if (total_copies !== undefined) {
        const activeLoans = inMemoryData.transactions.filter(t => t.book_id === parseInt(id) && t.status === 'active').length;
        if (activeLoans > 0) {
          return res.status(400).json({ error: 'Cannot change total copies while there are active loans' });
        }
        book.total_copies = total_copies;
        book.available_copies = total_copies;
      }
      
      if (title) book.title = title;
      if (author) book.author = author;
      if (isbn) book.isbn = isbn;
      if (genre) book.genre = genre;
      if (shelf_location !== undefined) book.shelf_location = shelf_location;
      if (daily_rental_price !== undefined) book.daily_rental_price = parseFloat(daily_rental_price);
      
      updatedBook = book;
    }
    
    await logActivity('update', 'book', parseInt(id), `Updated book: ${updatedBook.title}`, { title, author, genre }, null, req.user.id);
    
    res.json(updatedBook);
  } catch (error) {
    res.status(400).json({ error: 'Failed to update book' });
  }
});

// Delete book
app.delete('/api/books/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  
  try {
    // Check for active loans
    let activeLoans;
    if (useDatabase) {
      const result = await pool.query('SELECT COUNT(*) FROM transactions WHERE book_id = $1 AND status = $2', [id, 'active']);
      activeLoans = parseInt(result.rows[0].count);
    } else {
      activeLoans = inMemoryData.transactions.filter(t => t.book_id === parseInt(id) && t.status === 'active').length;
    }
    
    if (activeLoans > 0) {
      return res.status(400).json({ error: 'Cannot delete book with active loans' });
    }
    
    let deletedBook;
    if (useDatabase) {
      const result = await pool.query('DELETE FROM books WHERE id = $1 RETURNING *', [id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Book not found' });
      deletedBook = result.rows[0];
    } else {
      const idx = inMemoryData.books.findIndex(b => b.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Book not found' });
      deletedBook = inMemoryData.books.splice(idx, 1)[0];
    }
    
    await logActivity('delete', 'book', parseInt(id), `Deleted book: ${deletedBook.title}`, { book_code: deletedBook.book_code }, null, req.user.id);
    
    res.json({ message: 'Book deleted successfully', book: deletedBook });
  } catch (error) {
    res.status(400).json({ error: 'Failed to delete book' });
  }
});

// ==================== MEMBER ROUTES ====================

// Get all members
app.get('/api/members', authenticateToken, async (req, res) => {
  const { status, search } = req.query;
  try {
    let members;
    if (useDatabase) {
      let query = 'SELECT * FROM members WHERE 1=1';
      const params = [];
      
      if (status) {
        query += ' AND status = $1';
        params.push(status);
      }
      
      if (search) {
        query += ' AND (full_name ILIKE $' + (params.length + 1) + ' OR student_id ILIKE $' + (params.length + 1) + ' OR grade_class ILIKE $' + (params.length + 1) + ')';
        params.push(`%${search}%`);
      }
      
      query += ' ORDER BY full_name';
      const result = await pool.query(query, params);
      members = result.rows;
    } else {
      members = inMemoryData.members.filter(member => {
        if (search) {
          const searchLower = search.toLowerCase();
          return member.full_name.toLowerCase().includes(searchLower) || 
                 member.student_id.toLowerCase().includes(searchLower) ||
                 member.grade_class.toLowerCase().includes(searchLower);
        }
        return true;
      });
    }
    res.json(members);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch members' });
  }
});

// Get member by student code - MUST COME BEFORE /api/members/:id
app.get('/api/members/code/:code', authenticateToken, async (req, res) => {
  const { code } = req.params;
  try {
    let member;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM members WHERE student_id = $1 OR student_id ILIKE $2', [code, `%${code}%`]);
      member = result.rows[0];
    } else {
      member = inMemoryData.members.find(m => m.student_id === code || m.student_id.toLowerCase().includes(code.toLowerCase()));
    }
    
    if (!member) return res.status(404).json({ error: 'Member not found with this code' });
    res.json(member);
  } catch (error) {
    res.status(500).json({ error: 'Failed to find member' });
  }
});

// Get single member with history
app.get('/api/members/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    let member;
    let transactions = [];
    let totalFines = 0;
    let pendingFines = 0;
    
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM members WHERE id = $1', [id]);
      member = result.rows[0];
      if (!member) return res.status(404).json({ error: 'Member not found' });
      
      const transResult = await pool.query(`
        SELECT t.*, b.title, b.book_code, b.author
        FROM transactions t
        JOIN books b ON t.book_id = b.id
        WHERE t.member_id = $1
        ORDER BY t.issue_date DESC
      `, [id]);
      transactions = transResult.rows;
      
      const finesResult = await pool.query('SELECT SUM(amount) as total, SUM(CASE WHEN status = $1 THEN amount ELSE 0 END) as pending FROM fines WHERE member_id = $2', ['paid', id]);
      totalFines = parseFloat(finesResult.rows[0].total) || 0;
      pendingFines = parseFloat(finesResult.rows[0].pending) || 0;
    } else {
      member = inMemoryData.members.find(m => m.id === parseInt(id, 10));
      if (!member) return res.status(404).json({ error: 'Member not found' });
      transactions = inMemoryData.transactions.filter(t => t.member_id === parseInt(id, 10));
    }
    
    res.json({ member, transactions, totalFines, pendingFines });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch member details' });
  }
});

// Add new member
app.post('/api/members', authenticateToken, async (req, res) => {
  const { full_name, grade_class, email, phone } = req.body;
  
  try {
    const studentId = await generateStudentId(grade_class);
    let newMember;
    
    if (useDatabase) {
      const result = await pool.query(`
        INSERT INTO members (student_id, full_name, grade_class, email, phone)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
      `, [studentId, full_name, grade_class, email, phone]);
      newMember = result.rows[0];
     } else {
      newMember = {
        id: nextMemberId++,
        student_id: studentId,
        full_name, grade_class, email, phone,
        status: 'active',
        registration_date: new Date().toISOString().split('T')[0]
      };
      inMemoryData.members.push(newMember);
    }
    
    await logActivity('create', 'member', newMember.id, `Added new member: ${full_name}`, { student_id: studentId }, null, req.user.id);
    
    res.json(newMember);
  } catch (error) {
    res.status(400).json({ error: 'Failed to add member - ' + error.message });
  }
});

// Update member
app.put('/api/members/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { full_name, grade_class, email, phone, status } = req.body;
  
  try {
    let updatedMember;
    
if (useDatabase) {
       const result = await pool.query(`
         UPDATE members SET 
           full_name = COALESCE($1, full_name),
           grade_class = COALESCE($2, grade_class),
           email = COALESCE($3, email),
           phone = COALESCE($4, phone)
         WHERE id = $5
         RETURNING *
       `, [full_name, grade_class, email, phone, id]);
      
      if (result.rows.length === 0) return res.status(404).json({ error: 'Member not found' });
      updatedMember = result.rows[0];
    } else {
      const idx = inMemoryData.members.findIndex(m => m.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Member not found' });
      
const member = inMemoryData.members[idx];
       if (full_name) member.full_name = full_name;
       if (grade_class) member.grade_class = grade_class;
       if (email) member.email = email;
       if (phone) member.phone = phone;
       
       updatedMember = member;
     }
     
     await logActivity('update', 'member', parseInt(id), `Updated member: ${updatedMember.full_name}`, {}, null, req.user.id);
    
    res.json(updatedMember);
  } catch (error) {
    res.status(400).json({ error: 'Failed to update member' });
  }
});

// Delete member
app.delete('/api/members/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  
  try {
    // Check for active transactions
    let activeTrans;
    if (useDatabase) {
      const result = await pool.query('SELECT COUNT(*) FROM transactions WHERE member_id = $1 AND status = $2', [id, 'active']);
      activeTrans = parseInt(result.rows[0].count);
    } else {
      activeTrans = inMemoryData.transactions.filter(t => t.member_id === parseInt(id) && t.status === 'active').length;
    }
    
    if (activeTrans > 0) {
      return res.status(400).json({ error: 'Cannot delete member with active loans' });
    }
    
    let deletedMember;
    if (useDatabase) {
      const result = await pool.query('DELETE FROM members WHERE id = $1 RETURNING *', [id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Member not found' });
      deletedMember = result.rows[0];
    } else {
      const idx = inMemoryData.members.findIndex(m => m.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Member not found' });
      deletedMember = inMemoryData.members.splice(idx, 1)[0];
    }
    
    await logActivity('delete', 'member', parseInt(id), `Deleted member: ${deletedMember.full_name}`, { student_id: deletedMember.student_id }, null, req.user.id);
    
    res.json({ message: 'Member deleted successfully', member: deletedMember });
  } catch (error) {
    res.status(400).json({ error: 'Failed to delete member' });
  }
});

// Delete transaction
app.delete('/api/transactions/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  
  try {
    let transaction;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM transactions WHERE id = $1', [id]);
      transaction = result.rows[0];
      if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
      
      await pool.query('DELETE FROM transactions WHERE id = $1', [id]);
    } else {
      const idx = inMemoryData.transactions.findIndex(t => t.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Transaction not found' });
      transaction = inMemoryData.transactions.splice(idx, 1)[0];
    }
    
    // If transaction was active, return the book
    if (transaction.status === 'active') {
      if (useDatabase) {
        await pool.query('UPDATE books SET available_copies = available_copies + 1 WHERE id = $1', [transaction.book_id]);
      } else {
        const bookIdx = inMemoryData.books.findIndex(b => b.id === transaction.book_id);
        if (bookIdx !== -1) inMemoryData.books[bookIdx].available_copies++;
      }
    }
    
    await logActivity('delete', 'transaction', parseInt(id), `Deleted transaction`, {}, null, req.user.id);
    
    res.json({ message: 'Transaction deleted successfully' });
  } catch (error) {
    res.status(400).json({ error: 'Failed to delete transaction' });
  }
});

// ==================== BORROW ROUTES ====================

// Borrow a book (free, 14 days)
app.post('/api/borrow', authenticateToken, async (req, res) => {
  const { book_id, member_id } = req.body;
  
  try {
    // Get book
    let book;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM books WHERE id = $1', [book_id]);
      book = result.rows[0];
    } else {
      book = inMemoryData.books.find(b => b.id === parseInt(book_id));
    }
    
    if (!book) return res.status(404).json({ error: 'Book not found' });
    if (book.available_copies <= 0) return res.status(400).json({ error: 'No copies available' });
    
    // Get member
    let member;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM members WHERE id = $1', [member_id]);
      member = result.rows[0];
    } else {
      member = inMemoryData.members.find(m => m.id === parseInt(member_id));
    }
    
if (!member) return res.status(404).json({ error: 'Member not found' });
    
    // Check if member already has this book borrowed
    let existingBorrow;
    if (useDatabase) {
      const result = await pool.query('SELECT * FROM transactions WHERE member_id = $1 AND book_id = $2 AND status = $3', [member_id, book_id, 'active']);
      existingBorrow = result.rows[0];
    } else {
      existingBorrow = inMemoryData.transactions.find(t => t.member_id === member_id && t.book_id === book_id && t.status === 'active');
    }
    
    if (existingBorrow) return res.status(400).json({ error: 'Member already has this book borrowed' });
    
    const issueDate = new Date();
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14); // 14 days borrowing period
    
    let newTransaction;
    if (useDatabase) {
      const result = await pool.query(`
        INSERT INTO transactions (transaction_type, book_id, member_id, issue_date, due_date, status)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `, ['borrow', book_id, member_id, issueDate, dueDate, 'active']);
      newTransaction = result.rows[0];
      
      await pool.query('UPDATE books SET available_copies = available_copies - 1 WHERE id = $1', [book_id]);
    } else {
      newTransaction = {
        id: nextTransactionId++,
        transaction_type: 'borrow',
        book_id: parseInt(book_id),
        member_id: parseInt(member_id),
        issue_date: issueDate.toISOString(),
        due_date: dueDate.toISOString(),
        return_date: null,
        status: 'active',
        rental_price_per_day: 0,
        total_rental_cost: 0,
        fine_amount: 0,
        fine_paid: false
      };
      inMemoryData.transactions.push(newTransaction);
      
      const bookIdx = inMemoryData.books.findIndex(b => b.id === book_id);
      inMemoryData.books[bookIdx].available_copies--;
    }
    
    await logActivity('borrow', 'transaction', newTransaction.id, 
      `${member.full_name} borrowed "${book.title}"`, 
      { book_title: book.title, due_date: dueDate.toISOString() }, 
      null, req.user.id);
    
    res.json(newTransaction);
  } catch (error) {
    res.status(500).json({ error: 'Failed to borrow book - ' + error.message });
  }
});


// Return a book
app.post('/api/return/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { waive_fine = false, member_code } = req.body;
  
  try {
    const returnDate = new Date();
    let transaction;
    let book;
    let member;
    let fineData;
    
    if (useDatabase) {
      const transResult = await pool.query('SELECT * FROM transactions WHERE id = $1 AND status = $2', [id, 'active']);
      if (transResult.rows.length === 0) return res.status(404).json({ error: 'Active transaction not found or already returned' });
      transaction = transResult.rows[0];
      
      const bookResult = await pool.query('SELECT * FROM books WHERE id = $1', [transaction.book_id]);
      book = bookResult.rows[0];
      
      const memberResult = await pool.query('SELECT * FROM members WHERE id = $1', [transaction.member_id]);
      member = memberResult.rows[0];
      
      if (!book) return res.status(404).json({ error: 'Book not found' });
      if (!member) return res.status(404).json({ error: 'Member not found' });
      
      // Verify member code if provided
      if (member_code && member.student_id !== member_code) {
        return res.status(403).json({ error: 'Member code does not match the borrower' });
      }
      
      // Calculate fine if overdue
      fineData = calculateFine(transaction.due_date, returnDate);
      
      // Update transaction
      await pool.query(`
        UPDATE transactions SET 
          status = $1, 
          return_date = $2, 
          fine_amount = $3
        WHERE id = $4
      `, ['returned', returnDate, fineData.fineAmount, id]);
      
      // Update book available copies
      await pool.query('UPDATE books SET available_copies = available_copies + 1 WHERE id = $1', [transaction.book_id]);
      
      // Create fine record if applicable
      if (fineData.fineAmount > 0 && !waive_fine) {
        await pool.query(`
          INSERT INTO fines (transaction_id, member_id, amount, reason, days_overdue, status)
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [id, transaction.member_id, fineData.fineAmount, `Overdue by ${fineData.daysOverdue} days`, fineData.daysOverdue, 'pending']);
      }
    } else {
      const transIdx = inMemoryData.transactions.findIndex(t => t.id === parseInt(id) && t.status === 'active');
      if (transIdx === -1) return res.status(404).json({ error: 'Active transaction not found' });
      transaction = inMemoryData.transactions[transIdx];
      
      book = inMemoryData.books.find(b => b.id === transaction.book_id);
      member = inMemoryData.members.find(m => m.id === transaction.member_id);
      
      // Verify member code if provided
      if (member_code && member.student_id !== member_code) {
        return res.status(403).json({ error: 'Member code does not match the borrower' });
      }
      
      if (!book) return res.status(404).json({ error: 'Book not found' });
      if (!member) return res.status(404).json({ error: 'Member not found' });
      
      // Calculate fine if overdue
      fineData = calculateFine(transaction.due_date, returnDate);
      
      transaction.status = 'returned';
      transaction.return_date = returnDate.toISOString();
      transaction.fine_amount = fineData.fineAmount;
      
      // Update book available copies
      const bookIdx = inMemoryData.books.findIndex(b => b.id === transaction.book_id);
      inMemoryData.books[bookIdx].available_copies++;
      
      // Create fine record if applicable
      if (fineData.fineAmount > 0 && !waive_fine) {
        inMemoryData.fines.push({
          id: nextFineId++,
          transaction_id: transaction.id,
          member_id: transaction.member_id,
          amount: fineData.fineAmount,
          reason: `Overdue by ${fineData.daysOverdue} days`,
          days_overdue: fineData.daysOverdue,
          status: 'pending',
          created_at: returnDate.toISOString()
        });
      }
    }
    
    await logActivity('return', 'transaction', parseInt(id), 
      `${member.full_name} returned "${book.title}"`, 
      { book_title: book.title, fine_amount: fineData.fineAmount, days_overdue: fineData.daysOverdue }, 
      null, req.user.id);
    
    res.json({ 
      message: 'Book returned successfully', 
      transaction, 
      fine: fineData.fineAmount > 0 ? fineData : null 
    });
  } catch (error) {
    console.error('Return book error:', error);
    res.status(500).json({ error: 'Failed to return book - ' + error.message });
  }
});

// Get all active transactions
app.get('/api/transactions', authenticateToken, async (req, res) => {
  const { status, type, overdue } = req.query;
  
  try {
    let transactions;
    
    if (useDatabase) {
      let query = `
        SELECT t.*, b.title as book_title, b.book_code, b.author, 
               m.full_name as member_name, m.student_id, m.grade_class
        FROM transactions t
        JOIN books b ON t.book_id = b.id
        JOIN members m ON t.member_id = m.id
        WHERE 1=1
      `;
      const params = [];
      
      if (status) {
        query += ' AND t.status = $' + (params.length + 1);
        params.push(status);
      }
      
      if (type) {
        query += ' AND t.transaction_type = $' + (params.length + 1);
        params.push(type);
      }
      
      if (overdue === 'true') {
        query += ' AND t.status = $' + (params.length + 1) + ' AND t.due_date < CURRENT_TIMESTAMP';
        params.push('active');
      }
      
      query += ' ORDER BY t.issue_date DESC';
      const result = await pool.query(query, params);
      transactions = result.rows;
    } else {
      transactions = inMemoryData.transactions.filter(t => {
        if (status && t.status !== status) return false;
        if (type && t.transaction_type !== type) return false;
        if (overdue === 'true' && !(t.status === 'active' && new Date(t.due_date) < new Date())) return false;
        return true;
      }).map(t => {
        const book = inMemoryData.books.find(b => b.id === t.book_id);
        const member = inMemoryData.members.find(m => m.id === t.member_id);
        return {
          ...t,
          book_title: book?.title,
          book_code: book?.book_code,
          author: book?.author,
          member_name: member?.full_name,
          student_id: member?.student_id,
          grade_class: member?.grade_class
        };
      });
    }
    
    res.json(transactions);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

// ==================== FINE ROUTES ====================

// Get all fines
app.get('/api/fines', authenticateToken, async (req, res) => {
  const { status, member_id } = req.query;
  
  try {
    let fines;
    
    if (useDatabase) {
      let query = `
        SELECT f.*, m.full_name as member_name, m.student_id, b.title as book_title
        FROM fines f
        JOIN members m ON f.member_id = m.id
        JOIN transactions t ON f.transaction_id = t.id
        JOIN books b ON t.book_id = b.id
        WHERE 1=1
      `;
      const params = [];
      
      if (status) {
        query += ' AND f.status = $' + (params.length + 1);
        params.push(status);
      }
      
      if (member_id) {
        query += ' AND f.member_id = $' + (params.length + 1);
        params.push(member_id);
      }
      
      query += ' ORDER BY f.created_at DESC';
      const result = await pool.query(query, params);
      fines = result.rows;
    } else {
      fines = inMemoryData.fines.filter(f => {
        if (status && f.status !== status) return false;
        if (member_id && f.member_id !== parseInt(member_id)) return false;
        return true;
      }).map(f => {
        const member = inMemoryData.members.find(m => m.id === f.member_id);
        const transaction = inMemoryData.transactions.find(t => t.id === f.transaction_id);
        const book = transaction ? inMemoryData.books.find(b => b.id === transaction.book_id) : null;
        return {
          ...f,
          member_name: member?.full_name,
          student_id: member?.student_id,
          book_title: book?.title
        };
      });
    }
    
    res.json(fines);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch fines' });
  }
});

// Pay fine
app.patch('/api/fines/:id/pay', authenticateToken, async (req, res) => {
  const { id } = req.params;
  
  try {
    let updatedFine;
    
    if (useDatabase) {
      const result = await pool.query(`
        UPDATE fines SET status = $1, paid_at = $2 WHERE id = $3 RETURNING *
      `, ['paid', new Date(), id]);
      
      if (result.rows.length === 0) return res.status(404).json({ error: 'Fine not found' });
      updatedFine = result.rows[0];
    } else {
      const idx = inMemoryData.fines.findIndex(f => f.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Fine not found' });
      
      inMemoryData.fines[idx].status = 'paid';
      inMemoryData.fines[idx].paid_at = new Date().toISOString();
      updatedFine = inMemoryData.fines[idx];
    }
    
    await logActivity('fine_paid', 'fine', parseInt(id), `Fine of ${updatedFine.amount} RWF paid`, {}, null, req.user.id);
    
    res.json(updatedFine);
  } catch (error) {
    res.status(400).json({ error: 'Failed to process fine payment' });
  }
});

// Waive fine
app.patch('/api/fines/:id/waive', authenticateToken, async (req, res) => {
  const { id } = req.params;
  
  try {
    let updatedFine;
    
    if (useDatabase) {
      const result = await pool.query(`
        UPDATE fines SET status = $1 WHERE id = $2 RETURNING *
      `, ['waived', id]);
      
      if (result.rows.length === 0) return res.status(404).json({ error: 'Fine not found' });
      updatedFine = result.rows[0];
    } else {
      const idx = inMemoryData.fines.findIndex(f => f.id === parseInt(id));
      if (idx === -1) return res.status(404).json({ error: 'Fine not found' });
      
      inMemoryData.fines[idx].status = 'waived';
      updatedFine = inMemoryData.fines[idx];
    }
    
    await logActivity('fine_waived', 'fine', parseInt(id), `Fine waived`, {}, null, req.user.id);
    
    res.json(updatedFine);
  } catch (error) {
    res.status(400).json({ error: 'Failed to waive fine' });
  }
});

// ==================== REPORTS/DASHBOARD ROUTES ====================

app.get('/api/reports/dashboard', authenticateToken, async (req, res) => {
  try {
    let stats = {};
    
    if (useDatabase) {
      // Total books
      const totalBooksResult = await pool.query('SELECT SUM(total_copies) as total FROM books');
      const totalAvailableResult = await pool.query('SELECT SUM(available_copies) as available FROM books');
      
      // Active transactions
      const activeTransactionsResult = await pool.query("SELECT COUNT(*) FROM transactions WHERE status = 'active'");
      
      // Overdue books
      const overdueResult = await pool.query("SELECT COUNT(*) FROM transactions WHERE status = 'active' AND due_date < CURRENT_TIMESTAMP");
      
      // Total members
      const totalMembersResult = await pool.query("SELECT COUNT(*) FROM members WHERE status = 'active'");
      
      // Pending fines
      const pendingFinesResult = await pool.query("SELECT SUM(amount) as total FROM fines WHERE status = 'pending'");
      
      // Paid fines (total revenue from fines)
      const paidFinesResult = await pool.query("SELECT SUM(amount) as total FROM fines WHERE status = 'paid'");
      
      // Rental revenue
      const rentalRevenueResult = await pool.query("SELECT SUM(total_rental_cost) as total FROM transactions WHERE status = 'returned' AND transaction_type = 'rent'");
      
      // Top borrowed books
      const topBooksResult = await pool.query(`
        SELECT b.title, b.book_code, COUNT(t.id) as borrow_count
        FROM books b
        LEFT JOIN transactions t ON b.id = t.book_id
        GROUP BY b.id, b.title, b.book_code
        ORDER BY borrow_count DESC
        LIMIT 5
      `);
      
      // Most active students
      const topStudentsResult = await pool.query(`
        SELECT m.full_name, m.student_id, m.grade_class, COUNT(t.id) as borrow_count
        FROM members m
        LEFT JOIN transactions t ON m.id = t.member_id
        GROUP BY m.id, m.full_name, m.student_id, m.grade_class
        ORDER BY borrow_count DESC
        LIMIT 5
      `);
      
      // Genre distribution
      const genreResult = await pool.query(`
        SELECT genre, COUNT(*) as book_count, SUM(total_copies) as total_copies
        FROM books
        GROUP BY genre
        ORDER BY book_count DESC
      `);
      
      // Books out of stock
      const outOfStockResult = await pool.query('SELECT COUNT(*) FROM books WHERE available_copies = 0');
      
      stats = {
        totalBooks: parseInt(totalBooksResult.rows[0].total) || 0,
        availableBooks: parseInt(totalAvailableResult.rows[0].available) || 0,
        borrowedBooks: stats.totalBooks - stats.availableBooks,
        activeTransactions: parseInt(activeTransactionsResult.rows[0].count) || 0,
        overdueBooks: parseInt(overdueResult.rows[0].count) || 0,
        totalMembers: parseInt(totalMembersResult.rows[0].count) || 0,
        pendingFines: parseFloat(pendingFinesResult.rows[0].total) || 0,
        paidFines: parseFloat(paidFinesResult.rows[0].total) || 0,
        rentalRevenue: parseFloat(rentalRevenueResult.rows[0].total) || 0,
        outOfStockBooks: parseInt(outOfStockResult.rows[0].count) || 0,
        topBorrowedBooks: topBooksResult.rows,
        topStudents: topStudentsResult.rows,
        genreDistribution: genreResult.rows
      };
    } else {
      // In-memory calculations
      const totalBooks = inMemoryData.books.reduce((sum, b) => sum + b.total_copies, 0);
      const availableBooks = inMemoryData.books.reduce((sum, b) => sum + b.available_copies, 0);
      const activeTransactions = inMemoryData.transactions.filter(t => t.status === 'active').length;
      const overdueTransactions = inMemoryData.transactions.filter(t => t.status === 'active' && new Date(t.due_date) < new Date());
      const activeMembers = inMemoryData.members.length;
      const pendingFines = inMemoryData.fines.filter(f => f.status === 'pending').reduce((sum, f) => sum + f.amount, 0);
      const paidFines = inMemoryData.fines.filter(f => f.status === 'paid').reduce((sum, f) => sum + f.amount, 0);
      const rentalRevenue = inMemoryData.transactions.filter(t => t.status === 'returned' && t.transaction_type === 'rent').reduce((sum, t) => sum + (t.total_rental_cost || 0), 0);
      const outOfStockBooks = inMemoryData.books.filter(b => b.available_copies === 0).length;
      
      // Top borrowed books
      const bookBorrowCounts = {};
      inMemoryData.transactions.forEach(t => {
        if (!bookBorrowCounts[t.book_id]) bookBorrowCounts[t.book_id] = 0;
        bookBorrowCounts[t.book_id]++;
      });
      const topBooks = Object.entries(bookBorrowCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([bookId, count]) => {
          const book = inMemoryData.books.find(b => b.id === parseInt(bookId));
          return { title: book?.title, book_code: book?.book_code, borrow_count: count };
        });
      
      // Top students
      const memberBorrowCounts = {};
      inMemoryData.transactions.forEach(t => {
        if (!memberBorrowCounts[t.member_id]) memberBorrowCounts[t.member_id] = 0;
        memberBorrowCounts[t.member_id]++;
      });
      const topStudents = Object.entries(memberBorrowCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([memberId, count]) => {
          const member = inMemoryData.members.find(m => m.id === parseInt(memberId));
          return { full_name: member?.full_name, student_id: member?.student_id, grade_class: member?.grade_class, borrow_count: count };
        });
      
      // Genre distribution
      const genreDist = {};
      inMemoryData.books.forEach(b => {
        if (!genreDist[b.genre]) genreDist[b.genre] = { book_count: 0, total_copies: 0 };
        genreDist[b.genre].book_count++;
        genreDist[b.genre].total_copies += b.total_copies;
      });
      const genreDistribution = Object.entries(genreDist).map(([genre, data]) => ({
        genre, ...data
      })).sort((a, b) => b.book_count - a.book_count);
      
      stats = {
        totalBooks,
        availableBooks,
        borrowedBooks: totalBooks - availableBooks,
        activeTransactions,
        overdueBooks: overdueTransactions.length,
        totalMembers: activeMembers,
        pendingFines,
        paidFines,
        rentalRevenue,
        outOfStockBooks,
        topBorrowedBooks: topBooks,
        topStudents: topStudents,
        genreDistribution: genreDistribution
      };
    }
    
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

// Get activity logs
app.get('/api/activity-logs', authenticateToken, async (req, res) => {
  const { limit = 50, entity_type } = req.query;
  
  try {
    let logs;
    
    if (useDatabase) {
      let query = `
        SELECT * FROM activity_logs 
        WHERE 1=1
      `;
      const params = [];
      
      if (entity_type) {
        query += ' AND entity_type = $' + (params.length + 1);
        params.push(entity_type);
      }
      
      query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
      params.push(parseInt(limit));
      
      const result = await pool.query(query, params);
      logs = result.rows;
    } else {
      logs = inMemoryData.activityLogs
        .filter(l => !entity_type || l.entity_type === entity_type)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, parseInt(limit));
    }
    
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch activity logs' });
  }
});

// ==================== OVERDUE CHECK ====================

// Get overdue transactions
app.get('/api/overdue', authenticateToken, async (req, res) => {
  try {
    let overdue;
    
    if (useDatabase) {
      const result = await pool.query(`
        SELECT t.*, b.title as book_title, b.book_code, b.author,
               m.full_name as member_name, m.student_id, m.grade_class, m.email, m.phone,
               EXTRACT(DAYS FROM CURRENT_TIMESTAMP - t.due_date) as days_overdue
        FROM transactions t
        JOIN books b ON t.book_id = b.id
        JOIN members m ON t.member_id = m.id
        WHERE t.status = 'active' AND t.due_date < CURRENT_TIMESTAMP
        ORDER BY t.due_date ASC
      `);
      overdue = result.rows;
    } else {
      overdue = inMemoryData.transactions
        .filter(t => t.status === 'active' && new Date(t.due_date) < new Date())
        .map(t => {
          const book = inMemoryData.books.find(b => b.id === t.book_id);
          const member = inMemoryData.members.find(m => m.id === t.member_id);
          const daysOverdue = Math.ceil((new Date() - new Date(t.due_date)) / (1000 * 60 * 60 * 24));
          return {
            ...t,
            book_title: book?.title,
            book_code: book?.book_code,
            author: book?.author,
            member_name: member?.full_name,
            student_id: member?.student_id,
            grade_class: member?.grade_class,
            email: member?.email,
            phone: member?.phone,
            days_overdue: daysOverdue
          };
        })
        .sort((a, b) => a.days_overdue - b.days_overdue);
    }
    
    res.json(overdue);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch overdue transactions' });
  }
});

// ==================== API INFO ====================

app.get('/api', (req, res) => {
  res.json({
    message: 'School Library Management System API',
    version: '2.0.0',
    status: 'running',
    features: [
      'Book Management (CRUD)',
      'Member Management (CRUD)',
      'Borrow System (14 days, free)',
      'Rent System (daily rates)',
      'Return with Fine Calculation (10 RWF/day)',
      'Activity Logging',
      'Dashboard Analytics',
      'Overdue Detection'
    ],
    endpoints: {
      auth: { login: 'POST /api/auth/login' },
      books: { 
        list: 'GET /api/books', 
        get: 'GET /api/books/:id', 
        add: 'POST /api/books', 
        update: 'PUT /api/books/:id', 
        delete: 'DELETE /api/books/:id' 
      },
      members: { 
        list: 'GET /api/members', 
        get: 'GET /api/members/:id', 
        add: 'POST /api/members', 
        update: 'PUT /api/members/:id' 
      },
      transactions: {
        borrow: 'POST /api/borrow',
        return: 'POST /api/return/:id',
        list: 'GET /api/transactions'
      },
      fines: {
        list: 'GET /api/fines',
        pay: 'PATCH /api/fines/:id/pay',
        waive: 'PATCH /api/fines/:id/waive'
      },
      reports: {
        dashboard: 'GET /api/reports/dashboard',
        overdue: 'GET /api/overdue',
        activityLogs: 'GET /api/activity-logs'
      }
    },
    demoAccount: {
      username: 'marcel',
      password: 'alan@2020'
    },
    hosting: {
      platform: 'Render',
      database: 'PostgreSQL (optional)'
    }
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// ==================== START SERVER ====================

const startServer = async () => {
  await initDB();
  app.listen(PORT, () => {
    console.log(`🚀 School Library Management System running on port ${PORT}`);
    console.log(`📚 Frontend: http://localhost:${PORT}`);
    console.log(`🔧 API: http://localhost:${PORT}/api`);
    console.log(`📖 Login: marcel / alan@2020`);
  });
};

startServer();