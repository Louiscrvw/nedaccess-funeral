import { AppDataSource } from '../config/typeorm.ops';

// Comprehensive list of common passwords
const commonPasswords = [
  '123456', '123456789', 'qwerty', 'password', '12345678', '111111', '123123',
  '1234567890', '1234567', 'qwerty123', '000000', '1q2w3e', 'aa12345678', 'abc123',
  'password1', '1234', 'qwertyuiop', '123321', 'password123', '987654321',
  '12345', '54321', '11111', '22222', '33333', '44444', '55555', '66666', '77777', '88888', '99999',
  'admin', 'administrator', 'root', 'user', 'guest', 'test', 'demo', 'sample',
  'letmein', 'welcome', 'login', 'pass', 'secret', 'master', 'god', 'love',
  'hello', 'world', 'computer', 'internet', 'money', 'business', 'work', 'home',
  'john', 'mary', 'michael', 'jennifer', 'robert', 'linda', 'william', 'elizabeth',
  'monkey', 'dragon', 'tiger', 'lion', 'elephant', 'bear', 'wolf', 'eagle',
  'football', 'soccer', 'basketball', 'baseball', 'tennis', 'golf', 'swimming', 'running',
  'red', 'blue', 'green', 'yellow', 'black', 'white', 'purple', 'orange',
  '1980', '1981', '1982', '1983', '1984', '1985', '1986', '1987', '1988', '1989',
  '1990', '1991', '1992', '1993', '1994', '1995', '1996', '1997', '1998', '1999',
  '2000', '2001', '2002', '2003', '2004', '2005', '2006', '2007', '2008', '2009',
  '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019',
  '2020', '2021', '2022', '2023', '2024'
];

async function reseedCommonPasswords() {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    console.log('Re-seeding common passwords table with plain text...\n');
    
    // Clear existing data
    await AppDataSource.query('DELETE FROM common_passwords');
    console.log('✅ Cleared existing data');
    
    // Insert new data
    for (const password of commonPasswords) {
      await AppDataSource.query(
        'INSERT INTO common_passwords (password_text, password_length, created_at) VALUES (@0, @1, GETUTCDATE())',
        [password, password.length]
      );
    }
    
    console.log(`✅ Inserted ${commonPasswords.length} common passwords`);
    
    // Verify the data
    const result = await AppDataSource.query('SELECT COUNT(*) as total FROM common_passwords');
    console.log(`Total records in database: ${result[0].total}`);
    
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await AppDataSource.destroy();
  }
}

reseedCommonPasswords();
