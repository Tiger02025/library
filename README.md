# 📚 School Library Management System

A complete, production-ready School Library Management System built with Node.js, Express.js, and PostgreSQL. Features comprehensive book management, member tracking, borrow/rent transactions, automatic fine calculation, and detailed analytics.

## ✨ Features

### 📖 Book Management
- **Complete Book Records**: Book Code (auto-generated), Title, Author, ISBN, Genre, Shelf Location
- **Stock Tracking**: Total copies, available copies with real-time updates
- **Daily Rental Pricing**: Set rental prices per book in RWF
- **Admin Tracking**: Records who added each book and when
- **Smart Filtering**: Search by title, author, ISBN, genre, or availability status

### 👥 Student Members Module
- **Member Registration**: Auto-generated Student ID, full name, grade/class, email, phone
- **Active/Inactive Status**: Manage member accounts
- **Complete History**: View all borrowing/renting history per member
- **Fine Tracking**: See total and pending fines per member

### 🔄 Borrow & Rent System
- **Borrow (Free)**: 14-day borrowing period, no charges
- **Rent (Paid)**: Daily rental rates in RWF, configurable rental periods
- **Smart Validation**: 
  - Cannot borrow unavailable books
  - Cannot double-borrow same book
  - Member must be active
- **Automatic Stock Updates**: Available copies update instantly

### ⚠️ Overdue & Fine System
- **Smart Detection**: Automatic overdue detection
- **Fine Calculation**: 10 RWF per overdue day
- **Fine Management**: Mark as paid or waive fines
- **Sidebar Alerts**: Red notification badge shows overdue count

### 📊 Reports & Analytics Dashboard
- **Top Borrowed Books**: Most popular titles
- **Most Active Students**: Highest borrowing activity
- **Genre Distribution**: Library collection breakdown
- **Financial Reports**: 
  - Total rental revenue
  - Pending fines
  - Paid fines
- **Stock Reports**: Out of stock books, available copies

### 📝 Activity Logging
- **Complete Audit Trail**: Every action is logged
- **Timestamps**: Automatic date/time for all operations
- **Detailed Records**: Who did what, when, and on which entity
- **Filterable Logs**: Filter by entity type (books, members, transactions)

## 🛠️ Tech Stack

- **Backend**: Node.js + Express.js
- **Database**: PostgreSQL (with in-memory fallback)
- **Authentication**: JWT tokens
- **Password Security**: bcrypt hashing
- **Frontend**: Vanilla JavaScript + Modern CSS

## 🚀 Getting Started

### Prerequisites
- Node.js (v14 or higher)
- PostgreSQL (optional - system works in-memory without it)
- npm or yarn

### Installation

1. **Clone or navigate to the project directory**:
   ```bash
   cd school-library-system
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure environment** (optional - works with defaults):
   ```bash
   # Copy .env.example to .env and configure
   cp .env.example .env
   ```

4. **Start the server**:
   ```bash
   npm start
   ```

5. **Access the application**:
   - Frontend: http://localhost:3000
   - API: http://localhost:3000/api

### Default Login
```
Username: admin
Password: admin123
```

## 📖 API Documentation

### Authentication
- `POST /api/auth/login` - Admin login

### Books
- `GET /api/books` - List all books (with filters: search, status, genre)
- `GET /api/books/:id` - Get book details with transaction history
- `POST /api/books` - Add new book
- `PUT /api/books/:id` - Update book
- `DELETE /api/books/:id` - Delete book (only if no active loans)

### Members
- `GET /api/members` - List all members (with filters)
- `GET /api/members/:id` - Get member details with history
- `POST /api/members` - Add new member
- `PUT /api/members/:id` - Update member

### Transactions
- `POST /api/borrow` - Borrow a book (14 days, free)
- `POST /api/rent` - Rent a book (daily rate, configurable days)
- `POST /api/return/:id` - Return a book (calculates fines if overdue)
- `GET /api/transactions` - List all transactions (with filters)

### Fines
- `GET /api/fines` - List all fines
- `PATCH /api/fines/:id/pay` - Mark fine as paid
- `PATCH /api/fines/:id/waive` - Waive a fine

### Reports
- `GET /api/reports/dashboard` - Dashboard statistics
- `GET /api/overdue` - List all overdue transactions
- `GET /api/activity-logs` - Activity logs

## 📊 Database Schema

### Tables
- **admins** - Administrator accounts
- **books** - Book inventory with all details
- **members** - Student/member records
- **transactions** - Borrow/rent records
- **fines** - Fine records for overdue books
- **activity_logs** - Audit trail of all actions

### Key Fields

#### Books
- `book_code` - Auto-generated unique code (BK-XXXX)
- `title`, `author`, `isbn`, `genre`
- `total_copies`, `available_copies`
- `shelf_location`, `daily_rental_price`
- `added_by`, `added_at`

#### Members
- `student_id` - Auto-generated unique ID (STU-XXX)
- `full_name`, `grade_class`, `email`, `phone`
- `status` (active/inactive)
- `registration_date`

#### Transactions
- `transaction_type` (borrow/rent)
- `issue_date`, `due_date`, `return_date`
- `status` (active/returned)
- `rental_price_per_day`, `total_rental_cost`
- `fine_amount`

## 🎨 Frontend Features

### Dashboard
- Real-time statistics cards
- Visual charts for analytics
- Quick access to all modules

### Books Tab
- Grid view of all books
- Filter by status (Available, Borrowed, Out of Stock)
- Filter by genre
- Search functionality
- Quick actions (Borrow, Rent, Delete)

### Members Tab
- Table view of all members
- View detailed member history
- Add new members
- Filter by status

### Transactions Tab
- View all borrow/rent records
- Filter by type and status
- Quick return action

### Overdue Tab
- List of all overdue books
- Shows days overdue and calculated fine
- Quick return action

### Fines Tab
- View all fines (pending, paid, waived)
- Mark fines as paid
- Waive fines

### Reports Tab
- Visual bar charts
- Top borrowed books
- Most active students
- Genre distribution
- Recent activity feed

### Activity Log Tab
- Complete audit trail
- Filterable by entity type
- Timestamped entries

## 🔒 Security

- JWT-based authentication
- Password hashing with bcrypt
- Protected API endpoints
- Role-based access control (admin only)

## 💾 Data Persistence

The system supports two modes:

1. **PostgreSQL Mode** (Production):
   - Full data persistence
   - Relational data integrity
   - Scalable for large libraries

2. **In-Memory Mode** (Development/Demo):
   - No database setup required
   - Perfect for testing and demos
   - Data resets on server restart

## 📱 Responsive Design

- Mobile-friendly interface
- Adapts to all screen sizes
- Touch-optimized controls

## 🔄 Automatic Features

- **Book Code Generation**: Auto-generates unique codes (BK-1001, BK-1002, etc.)
- **Student ID Generation**: Auto-generates member IDs (STU-001, STU-002, etc.)
- **Date/Time Stamping**: Automatic timestamps for all records
- **Stock Updates**: Real-time available copy counts
- **Fine Calculation**: Automatic 10 RWF/day for overdue books
- **Due Date Calculation**: Auto-calculates 14 days for borrow, configurable for rent

## 🎯 Business Logic

### Borrowing Rules
1. Member must be active
2. Book must have available copies
3. Member cannot borrow same book twice simultaneously
4. Standard borrowing period: 14 days
5. Free of charge

### Renting Rules
1. Member must be active
2. Book must have available copies
3. Daily rental rate from book record
4. Configurable rental period
5. Total cost calculated upfront

### Return Rules
1. Book returned → available copies increase
2. Overdue detection → automatic fine calculation
3. Fine = 10 RWF × days overdue
4. Fine can be paid or waived by admin

## 📈 Sample Data

The system comes pre-loaded with:
- 10 sample books across various genres
- 5 sample student members
- All books have rental prices set

## 🚧 Future Enhancements (Optional)

- Barcode/QR code scanning
- PDF receipt generation
- Email notifications for overdue books
- SMS reminders
- Multi-admin support with different roles
- Export reports to Excel/PDF
- Backup & restore functionality
- Real-time WebSocket updates

## 📄 License

MIT License - Feel free to use and modify for your needs.

## 🤝 Support

For issues, questions, or feature requests, please contact the development team.

---

**Built with ❤️ for School Libraries**

*Version 2.0.0 - Complete Library Management Solution*