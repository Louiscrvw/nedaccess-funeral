import { AppDataSource } from '../config/typeorm.ops';
import bcrypt from 'bcryptjs';

// Comprehensive list of common passwords from various sources
const commonPasswords = [
  // Top most common passwords
  '123456', '123456789', 'qwerty', 'password', '12345678', '111111', '123123',
  '1234567890', '1234567', 'qwerty123', '000000', '1q2w3e', 'aa12345678', 'abc123',
  'password1', '1234', 'qwertyuiop', '123321', 'password123', '987654321',
  
  // Numeric patterns
  '12345', '54321', '11111', '22222', '33333', '44444', '55555', '66666', '77777', '88888', '99999',
  '121212', '123123123', '1234321', '159753', '147258', '258369', '147852', '963852',
  '112233', '445566', '778899', '101010', '202020', '303030', '404040', '505050',
  
  // Common words
  'admin', 'administrator', 'root', 'user', 'guest', 'test', 'demo', 'sample',
  'letmein', 'welcome', 'login', 'pass', 'secret', 'master', 'god', 'love',
  'hello', 'world', 'computer', 'internet', 'system', 'access', 'enter',
  
  // Names
  'john', 'mary', 'david', 'michael', 'sarah', 'jennifer', 'robert', 'william',
  'james', 'patricia', 'richard', 'linda', 'charles', 'barbara', 'thomas', 'karen',
  'christopher', 'nancy', 'daniel', 'betty', 'matthew', 'helen', 'anthony', 'sandra',
  'mark', 'donna', 'donald', 'carol', 'steven', 'ruth', 'paul', 'sharon', 'andrew',
  'michelle', 'joshua', 'laura', 'kenneth', 'sarah', 'kevin', 'kimberly', 'brian',
  'deborah', 'george', 'dorothy', 'edward', 'lisa', 'ronald', 'nancy', 'timothy',
  'karen', 'jason', 'betty', 'jeffrey', 'helen', 'ryan', 'sandra', 'jacob', 'donna',
  
  // Animals
  'monkey', 'dragon', 'tiger', 'eagle', 'lion', 'bear', 'wolf', 'dog', 'cat',
  'horse', 'rabbit', 'elephant', 'penguin', 'dolphin', 'shark', 'snake', 'spider',
  
  // Sports
  'football', 'soccer', 'basketball', 'baseball', 'tennis', 'golf', 'hockey',
  'swimming', 'running', 'boxing', 'wrestling', 'cycling', 'skiing', 'surfing',
  
  // Colors
  'red', 'blue', 'green', 'yellow', 'black', 'white', 'purple', 'orange',
  'pink', 'brown', 'gray', 'silver', 'gold', 'violet', 'indigo', 'cyan',
  
  // Years
  '1980', '1981', '1982', '1983', '1984', '1985', '1986', '1987', '1988', '1989',
  '1990', '1991', '1992', '1993', '1994', '1995', '1996', '1997', '1998', '1999',
  '2000', '2001', '2002', '2003', '2004', '2005', '2006', '2007', '2008', '2009',
  '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019',
  '2020', '2021', '2022', '2023', '2024',
  
  // Common phrases
  'iloveyou', 'sunshine', 'princess', 'angel', 'sweetheart', 'lovely', 'beautiful',
  'gorgeous', 'awesome', 'amazing', 'fantastic', 'wonderful', 'perfect', 'special',
  'trustno1', 'whatever', 'nothing', 'nobody', 'somebody', 'everybody', 'anyone',
  
  // Keyboard patterns
  'qwerty', 'qwertyui', 'qwertyuiop', 'asdf', 'asdfgh', 'asdfghjk', 'asdfghjkl',
  'zxcv', 'zxcvbn', 'zxcvbnm', '1qaz', '2wsx', '3edc', '4rfv', '5tgb', '6yhn',
  '7ujm', '8ik', '9ol', '0p', 'qazwsx', 'qazwsxedc', 'wsxedc', 'edcrfv',
  'rfvtgb', 'tgbyhn', 'yhnujm', 'ujmik', 'ikol', 'olp', 'zaq1', 'xsw2',
  'cde3', 'vfr4', 'bgt5', 'nhy6', 'mju7', 'ki8', 'lo9', 'p0',
  
  // Security-related
  'secure', 'security', 'protected', 'private', 'confidential', 'classified',
  'restricted', 'authorized', 'authenticated', 'verified', 'validated',
  
  // Technology
  'windows', 'linux', 'apple', 'microsoft', 'google', 'facebook', 'twitter',
  'instagram', 'youtube', 'amazon', 'netflix', 'spotify', 'paypal', 'ebay',
  'yahoo', 'hotmail', 'gmail', 'outlook', 'firefox', 'chrome', 'safari',
  'internet', 'email', 'website', 'server', 'database', 'network', 'wifi',
  
  // Common combinations with numbers
  'password1', 'password12', 'password123', 'password1234', 'password12345',
  'admin123', 'admin1234', 'user123', 'user1234', 'guest123', 'guest1234',
  'test123', 'test1234', 'demo123', 'demo1234', 'sample123', 'sample1234',
  
  // Dates and months
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  
  // Simple variations
  'Password', 'PASSWORD', 'Admin', 'ADMIN', 'User', 'USER', 'Guest', 'GUEST',
  'Test', 'TEST', 'Demo', 'DEMO', 'Login', 'LOGIN', 'Welcome', 'WELCOME',
  
  // More numeric patterns
  '010203', '040506', '070809', '101112', '131415', '161718', '192021',
  '222324', '252627', '282930', '313233', '343536', '373839', '404142',
  
  // Simple letter combinations
  'aaa', 'aaaa', 'aaaaa', 'aaaaaa', 'aaaaaaa', 'aaaaaaaa',
  'abc', 'abcd', 'abcde', 'abcdef', 'abcdefg', 'abcdefgh',
  'xyz', 'zzz', 'zzzz', 'zzzzz', 'zzzzzz', 'zzzzzzz', 'zzzzzzzz',
  
  // Sports teams (common ones)
  'lakers', 'cowboys', 'yankees', 'patriots', 'warriors', 'celtics',
  'bulls', 'eagles', 'steelers', 'packers', 'giants', 'jets',
  
  // Countries
  'america', 'canada', 'england', 'france', 'germany', 'italy', 'spain',
  'japan', 'china', 'russia', 'brazil', 'australia', 'india', 'mexico',
  
  // Cities
  'newyork', 'losangeles', 'chicago', 'houston', 'phoenix', 'philadelphia',
  'sanantonio', 'sandiego', 'dallas', 'sanjose', 'austin', 'jacksonville',
  'london', 'paris', 'tokyo', 'sydney', 'toronto', 'vancouver',
  
  // More variations with special characters and numbers
  'password!', 'password@', 'password#', 'password$', 'password%',
  'admin!', 'admin@', 'admin#', 'admin$', 'admin%',
  '123456!', '123456@', '123456#', '123456$', '123456%',
  
  // Gaming related
  'gamer', 'gaming', 'player', 'game', 'nintendo', 'playstation', 'xbox',
  'steam', 'twitch', 'discord', 'minecraft', 'fortnite', 'pokemon',
  
  // Food related
  'pizza', 'burger', 'coffee', 'chocolate', 'cookie', 'cake', 'ice cream',
  'apple', 'banana', 'orange', 'grape', 'strawberry', 'cherry',
  
  // More keyboard patterns
  '1qw23e', 'q1w2e3', 'a1s2d3', 'z1x2c3', '1a2s3d', 'qw12', 'as12',
  'zx12', 'qa12', 'sw23', 'de34', 'fr45', 'gt56', 'hy67', 'ju78',
  
  // Weak but common patterns
  'abcd1234', '1234abcd', 'abc12345', '12345abc', 'qwer1234', '1234qwer',
  'pass1234', '1234pass', 'user1234', '1234user', 'test1234', '1234test'
];

// Generate additional variations programmatically
function generatePasswordVariations(): string[] {
  const variations: string[] = [];
  const baseWords = ['password', 'admin', 'user', 'test', 'demo', 'guest', 'login'];
  const numbers = ['1', '12', '123', '1234', '12345', '123456', '2024', '2023', '2022', '2021'];
  const years = ['1990', '1991', '1992', '1993', '1994', '1995', '1996', '1997', '1998', '1999', '2000'];
  
  // Add base words with numbers
  for (const word of baseWords) {
    for (const num of numbers) {
      variations.push(word + num);
      variations.push(num + word);
      variations.push(word.toUpperCase() + num);
      variations.push(word.charAt(0).toUpperCase() + word.slice(1) + num);
    }
  }
  
  // Add base words with years
  for (const word of baseWords) {
    for (const year of years) {
      variations.push(word + year);
      variations.push(year + word);
    }
  }
  
  // Add simple incremental patterns
  for (let i = 1; i <= 50; i++) {
    variations.push('password' + i);
    variations.push('admin' + i);
    variations.push('user' + i);
    variations.push('test' + i);
  }
  
  return variations;
}

async function seedCommonPasswords() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Starting to seed common passwords...');
    
    // Check if passwords already exist
    const existingCount = await AppDataSource.query('SELECT COUNT(*) as count FROM common_passwords');
    if (existingCount[0].count > 0) {
      console.log(`Common passwords already seeded (${existingCount[0].count} entries).`);
      console.log('Do you want to clear and re-seed? (This will delete existing data)');
      // For automated seeding, we'll skip if data exists
      console.log('Skipping seeding as data already exists. To force re-seed, delete existing data first.');
      return;
    }

    // Combine static list with generated variations
    const allPasswords = [...new Set([...commonPasswords, ...generatePasswordVariations()])];
    console.log(`Total unique passwords to seed: ${allPasswords.length}`);

    // Hash all common passwords
    const hashedPasswords = [];
    console.log('Hashing passwords...');
    
    for (let i = 0; i < allPasswords.length; i++) {
      const password = allPasswords[i];
      if (!password) continue; // Skip undefined passwords
      
      const hash = await bcrypt.hash(password, 12);
      hashedPasswords.push({
        password_hash: hash,
        password_length: password.length
      });
      
      // Show progress every 100 passwords
      if ((i + 1) % 100 === 0) {
        console.log(`Hashed ${i + 1}/${allPasswords.length} passwords...`);
      }
    }

    // Insert in batches to avoid SQL parameter limits
    const batchSize = 50; // Reduced batch size for SQL Server parameter limits
    console.log('Inserting passwords into database...');
    
    for (let i = 0; i < hashedPasswords.length; i += batchSize) {
      const batch = hashedPasswords.slice(i, i + batchSize);
      const values = batch.map((_, index) => `(@${index * 2}, @${index * 2 + 1})`).join(', ');
      const params = batch.flatMap(p => [p.password_hash, p.password_length]);
      
      await AppDataSource.query(
        `INSERT INTO common_passwords (password_hash, password_length) VALUES ${values}`,
        params
      );
      
      console.log(`Inserted batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(hashedPasswords.length / batchSize)}`);
    }

    console.log(`Successfully seeded ${hashedPasswords.length} common passwords!`);
    
    // Show statistics
    const stats = await AppDataSource.query(`
      SELECT 
        password_length,
        COUNT(*) as count
      FROM common_passwords 
      GROUP BY password_length 
      ORDER BY password_length
    `);
    
    console.log('Password length distribution:');
    stats.forEach((stat: any) => {
      console.log(`  Length ${stat.password_length}: ${stat.count} passwords`);
    });
    
  } catch (error) {
    console.error('Error seeding common passwords:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run if called directly
if (require.main === module) {
  seedCommonPasswords()
    .then(() => {
      console.log('Seeding completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Seeding failed:', error);
      process.exit(1);
    });
}

export { seedCommonPasswords };
