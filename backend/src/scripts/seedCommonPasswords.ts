import { AppDataSource } from '../config/typeorm.ops';
import bcrypt from 'bcryptjs';

const commonPasswords = [
  'password', '123456', '123456789', '12345678', '12345', '1234567', '1234567890',
  'qwerty', 'abc123', 'password123', 'admin', 'letmein', 'welcome', 'monkey',
  '1234567890', 'password1', 'qwerty123', 'dragon', 'master', 'hello', 'freedom',
  'whatever', 'qazwsx', 'trustno1', 'jordan', 'jennifer', 'zxcvbnm', 'asdfgh',
  'hunter', 'buster', 'soccer', 'harley', 'batman', 'andrew', 'tigger', 'sunshine',
  'iloveyou', '2000', 'charlie', 'robert', 'thomas', 'hockey', 'ranger', 'daniel',
  'hannah', 'maggie', 'jessica', 'chocolate', 'michelle', 'joshua', 'pepper',
  '1234', 'jordan23', 'killer', 'jennifer', 'zxcvbn', 'asdfghjkl', 'hunter2',
  'buster2', 'soccer1', 'harley1', 'batman1', 'andrew1', 'tigger1', 'sunshine1',
  'iloveyou1', '2001', 'charlie1', 'robert1', 'thomas1', 'hockey1', 'ranger1',
  'daniel1', 'hannah1', 'maggie1', 'jessica1', 'chocolate1', 'michelle1', 'joshua1',
  'pepper1', '12345', 'jordan24', 'killer1', 'password2', 'qwerty2', 'abc1234',
  'admin1', 'letmein1', 'welcome1', 'monkey1', 'dragon1', 'master1', 'hello1',
  'freedom1', 'whatever1', 'qazwsx1', 'trustno2', 'jordan25', 'jennifer1',
  'zxcvbn1', 'asdfgh1', 'hunter3', 'buster3', 'soccer2', 'harley2', 'batman2',
  'andrew2', 'tigger2', 'sunshine2', 'iloveyou2', '2002', 'charlie2', 'robert2',
  'thomas2', 'hockey2', 'ranger2', 'daniel2', 'hannah2', 'maggie2', 'jessica2',
  'chocolate2', 'michelle2', 'joshua2', 'pepper2', '12346', 'jordan26', 'killer2',
  'password3', 'qwerty3', 'abc1235', 'admin2', 'letmein2', 'welcome2', 'monkey2',
  'dragon2', 'master2', 'hello2', 'freedom2', 'whatever2', 'qazwsx2', 'trustno3',
  'jordan27', 'jennifer2', 'zxcvbn2', 'asdfgh2', 'hunter4', 'buster4', 'soccer3',
  'harley3', 'batman3', 'andrew3', 'tigger3', 'sunshine3', 'iloveyou3', '2003',
  'charlie3', 'robert3', 'thomas3', 'hockey3', 'ranger3', 'daniel3', 'hannah3',
  'maggie3', 'jessica3', 'chocolate3', 'michelle3', 'joshua3', 'pepper3', '12347',
  'jordan28', 'killer3', 'password4', 'qwerty4', 'abc1236', 'admin3', 'letmein3',
  'welcome3', 'monkey3', 'dragon3', 'master3', 'hello3', 'freedom3', 'whatever3',
  'qazwsx3', 'trustno4', 'jordan29', 'jennifer3', 'zxcvbn3', 'asdfgh3', 'hunter5',
  'buster5', 'soccer4', 'harley4', 'batman4', 'andrew4', 'tigger4', 'sunshine4',
  'iloveyou4', '2004', 'charlie4', 'robert4', 'thomas4', 'hockey4', 'ranger4',
  'daniel4', 'hannah4', 'maggie4', 'jessica4', 'chocolate4', 'michelle4', 'joshua4',
  'pepper4', '12348', 'jordan30', 'killer4', 'password5', 'qwerty5', 'abc1237',
  'admin4', 'letmein4', 'welcome4', 'monkey4', 'dragon4', 'master4', 'hello4',
  'freedom4', 'whatever4', 'qazwsx4', 'trustno5', 'jordan31', 'jennifer4',
  'zxcvbn4', 'asdfgh4', 'hunter6', 'buster6', 'soccer5', 'harley5', 'batman5',
  'andrew5', 'tigger5', 'sunshine5', 'iloveyou5', '2005', 'charlie5', 'robert5',
  'thomas5', 'hockey5', 'ranger5', 'daniel5', 'hannah5', 'maggie5', 'jessica5',
  'chocolate5', 'michelle5', 'joshua5', 'pepper5', '12349', 'jordan32', 'killer5',
  'password6', 'qwerty6', 'abc1238', 'admin5', 'letmein5', 'welcome5', 'monkey5',
  'dragon5', 'master5', 'hello5', 'freedom5', 'whatever5', 'qazwsx5', 'trustno6',
  'jordan33', 'jennifer5', 'zxcvbn5', 'asdfgh5', 'hunter7', 'buster7', 'soccer6',
  'harley6', 'batman6', 'andrew6', 'tigger6', 'sunshine6', 'iloveyou6', '2006',
  'charlie6', 'robert6', 'thomas6', 'hockey6', 'ranger6', 'daniel6', 'hannah6',
  'maggie6', 'jessica6', 'chocolate6', 'michelle6', 'joshua6', 'pepper6', '12350',
  'jordan34', 'killer6', 'password7', 'qwerty7', 'abc1239', 'admin6', 'letmein6',
  'welcome6', 'monkey6', 'dragon6', 'master6', 'hello6', 'freedom6', 'whatever6',
  'qazwsx6', 'trustno7', 'jordan35', 'jennifer6', 'zxcvbn6', 'asdfgh6', 'hunter8',
  'buster8', 'soccer7', 'harley7', 'batman7', 'andrew7', 'tigger7', 'sunshine7',
  'iloveyou7', '2007', 'charlie7', 'robert7', 'thomas7', 'hockey7', 'ranger7',
  'daniel7', 'hannah7', 'maggie7', 'jessica7', 'chocolate7', 'michelle7', 'joshua7',
  'pepper7', '12351', 'jordan36', 'killer7', 'password8', 'qwerty8', 'abc1240',
  'admin7', 'letmein7', 'welcome7', 'monkey7', 'dragon7', 'master7', 'hello7',
  'freedom7', 'whatever7', 'qazwsx7', 'trustno8', 'jordan37', 'jennifer7',
  'zxcvbn7', 'asdfgh7', 'hunter9', 'buster9', 'soccer8', 'harley8', 'batman8',
  'andrew8', 'tigger8', 'sunshine8', 'iloveyou8', '2008', 'charlie8', 'robert8',
  'thomas8', 'hockey8', 'ranger8', 'daniel8', 'hannah8', 'maggie8', 'jessica8',
  'chocolate8', 'michelle8', 'joshua8', 'pepper8', '12352', 'jordan38', 'killer8',
  'password9', 'qwerty9', 'abc1241', 'admin8', 'letmein8', 'welcome8', 'monkey8',
  'dragon8', 'master8', 'hello8', 'freedom8', 'whatever8', 'qazwsx8', 'trustno9',
  'jordan39', 'jennifer8', 'zxcvbn8', 'asdfgh8', 'hunter10', 'buster10', 'soccer9',
  'harley9', 'batman9', 'andrew9', 'tigger9', 'sunshine9', 'iloveyou9', '2009',
  'charlie9', 'robert9', 'thomas9', 'hockey9', 'ranger9', 'daniel9', 'hannah9',
  'maggie9', 'jessica9', 'chocolate9', 'michelle9', 'joshua9', 'pepper9', '12353',
  'jordan40', 'killer9', 'password10', 'qwerty10', 'abc1242', 'admin9', 'letmein9',
  'welcome9', 'monkey9', 'dragon9', 'master9', 'hello9', 'freedom9', 'whatever9',
  'qazwsx9', 'trustno10', 'jordan41', 'jennifer9', 'zxcvbn9', 'asdfgh9', 'hunter11',
  'buster11', 'soccer10', 'harley10', 'batman10', 'andrew10', 'tigger10', 'sunshine10',
  'iloveyou10', '2010', 'charlie10', 'robert10', 'thomas10', 'hockey10', 'ranger10',
  'daniel10', 'hannah10', 'maggie10', 'jessica10', 'chocolate10', 'michelle10', 'joshua10',
  'pepper10', '12354', 'jordan42', 'killer10', 'password11', 'qwerty11', 'abc1243',
  'admin10', 'letmein10', 'welcome10', 'monkey10', 'dragon10', 'master10', 'hello10',
  'freedom10', 'whatever10', 'qazwsx10', 'trustno11', 'jordan43', 'jennifer10',
  'zxcvbn10', 'asdfgh10', 'hunter12', 'buster12', 'soccer11', 'harley11', 'batman11',
  'andrew11', 'tigger11', 'sunshine11', 'iloveyou11', '2011', 'charlie11', 'robert11',
  'thomas11', 'hockey11', 'ranger11', 'daniel11', 'hannah11', 'maggie11', 'jessica11',
  'chocolate11', 'michelle11', 'joshua11', 'pepper11', '12355', 'jordan44', 'killer11',
  'password12', 'qwerty12', 'abc1244', 'admin11', 'letmein11', 'welcome11', 'monkey11',
  'dragon11', 'master11', 'hello11', 'freedom11', 'whatever11', 'qazwsx11', 'trustno12',
  'jordan45', 'jennifer11', 'zxcvbn11', 'asdfgh11', 'hunter13', 'buster13', 'soccer12',
  'harley12', 'batman12', 'andrew12', 'tigger12', 'sunshine12', 'iloveyou12', '2012',
  'charlie12', 'robert12', 'thomas12', 'hockey12', 'ranger12', 'daniel12', 'hannah12',
  'maggie12', 'jessica12', 'chocolate12', 'michelle12', 'joshua12', 'pepper12', '12356',
  'jordan46', 'killer12', 'password13', 'qwerty13', 'abc1245', 'admin12', 'letmein12',
  'welcome12', 'monkey12', 'dragon12', 'master12', 'hello12', 'freedom12', 'whatever12',
  'qazwsx12', 'trustno13', 'jordan47', 'jennifer12', 'zxcvbn12', 'asdfgh12', 'hunter14',
  'buster14', 'soccer13', 'harley13', 'batman13', 'andrew13', 'tigger13', 'sunshine13',
  'iloveyou13', '2013', 'charlie13', 'robert13', 'thomas13', 'hockey13', 'ranger13',
  'daniel13', 'hannah13', 'maggie13', 'jessica13', 'chocolate13', 'michelle13', 'joshua13',
  'pepper13', '12357', 'jordan48', 'killer13', 'password14', 'qwerty14', 'abc1246',
  'admin13', 'letmein13', 'welcome13', 'monkey13', 'dragon13', 'master13', 'hello13',
  'freedom13', 'whatever13', 'qazwsx13', 'trustno14', 'jordan49', 'jennifer13',
  'zxcvbn13', 'asdfgh13', 'hunter15', 'buster15', 'soccer14', 'harley14', 'batman14',
  'andrew14', 'tigger14', 'sunshine14', 'iloveyou14', '2014', 'charlie14', 'robert14',
  'thomas14', 'hockey14', 'ranger14', 'daniel14', 'hannah14', 'maggie14', 'jessica14',
  'chocolate14', 'michelle14', 'joshua14', 'pepper14', '12358', 'jordan50', 'killer14',
  'password15', 'qwerty15', 'abc1247', 'admin14', 'letmein14', 'welcome14', 'monkey14',
  'dragon14', 'master14', 'hello14', 'freedom14', 'whatever14', 'qazwsx14', 'trustno15',
  'jordan51', 'jennifer14', 'zxcvbn14', 'asdfgh14', 'hunter16', 'buster16', 'soccer15',
  'harley15', 'batman15', 'andrew15', 'tigger15', 'sunshine15', 'iloveyou15', '2015',
  'charlie15', 'robert15', 'thomas15', 'hockey15', 'ranger15', 'daniel15', 'hannah15',
  'maggie15', 'jessica15', 'chocolate15', 'michelle15', 'joshua15', 'pepper15', '12359',
  'jordan52', 'killer15', 'password16', 'qwerty16', 'abc1248', 'admin15', 'letmein15',
  'welcome15', 'monkey15', 'dragon15', 'master15', 'hello15', 'freedom15', 'whatever15',
  'qazwsx15', 'trustno16', 'jordan53', 'jennifer15', 'zxcvbn15', 'asdfgh15', 'hunter17',
  'buster17', 'soccer16', 'harley16', 'batman16', 'andrew16', 'tigger16', 'sunshine16',
  'iloveyou16', '2016', 'charlie16', 'robert16', 'thomas16', 'hockey16', 'ranger16',
  'daniel16', 'hannah16', 'maggie16', 'jessica16', 'chocolate16', 'michelle16', 'joshua16',
  'pepper16', '12360', 'jordan54', 'killer16', 'password17', 'qwerty17', 'abc1249',
  'admin16', 'letmein16', 'welcome16', 'monkey16', 'dragon16', 'master16', 'hello16',
  'freedom16', 'whatever16', 'qazwsx16', 'trustno17', 'jordan55', 'jennifer16',
  'zxcvbn16', 'asdfgh16', 'hunter18', 'buster18', 'soccer17', 'harley17', 'batman17',
  'andrew17', 'tigger17', 'sunshine17', 'iloveyou17', '2017', 'charlie17', 'robert17',
  'thomas17', 'hockey17', 'ranger17', 'daniel17', 'hannah17', 'maggie17', 'jessica17',
  'chocolate17', 'michelle17', 'joshua17', 'pepper17', '12361', 'jordan56', 'killer17',
  'password18', 'qwerty18', 'abc1250', 'admin17', 'letmein17', 'welcome17', 'monkey17',
  'dragon17', 'master17', 'hello17', 'freedom17', 'whatever17', 'qazwsx17', 'trustno18',
  'jordan57', 'jennifer17', 'zxcvbn17', 'asdfgh17', 'hunter19', 'buster19', 'soccer18',
  'harley18', 'batman18', 'andrew18', 'tigger18', 'sunshine18', 'iloveyou18', '2018',
  'charlie18', 'robert18', 'thomas18', 'hockey18', 'ranger18', 'daniel18', 'hannah18',
  'maggie18', 'jessica18', 'chocolate18', 'michelle18', 'joshua18', 'pepper18', '12362',
  'jordan58', 'killer18', 'password19', 'qwerty19', 'abc1251', 'admin18', 'letmein18',
  'welcome18', 'monkey18', 'dragon18', 'master18', 'hello18', 'freedom18', 'whatever18',
  'qazwsx18', 'trustno19', 'jordan59', 'jennifer18', 'zxcvbn18', 'asdfgh18', 'hunter20',
  'buster20', 'soccer19', 'harley19', 'batman19', 'andrew19', 'tigger19', 'sunshine19',
  'iloveyou19', '2019', 'charlie19', 'robert19', 'thomas19', 'hockey19', 'ranger19',
  'daniel19', 'hannah19', 'maggie19', 'jessica19', 'chocolate19', 'michelle19', 'joshua19',
  'pepper19', '12363', 'jordan60', 'killer19', 'password20', 'qwerty20', 'abc1252',
  'admin19', 'letmein19', 'welcome19', 'monkey19', 'dragon19', 'master19', 'hello19',
  'freedom19', 'whatever19', 'qazwsx19', 'trustno20', 'jordan61', 'jennifer19',
  'zxcvbn19', 'asdfgh19', 'hunter21', 'buster21', 'soccer20', 'harley20', 'batman20',
  'andrew20', 'tigger20', 'sunshine20', 'iloveyou20', '2020', 'charlie20', 'robert20',
  'thomas20', 'hockey20', 'ranger20', 'daniel20', 'hannah20', 'maggie20', 'jessica20',
  'chocolate20', 'michelle20', 'joshua20', 'pepper20', '12364', 'jordan62', 'killer20'
];

async function seedCommonPasswords() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Starting to seed common passwords...');
    
    // Check if passwords already exist
    const existingCount = await AppDataSource.query('SELECT COUNT(*) as count FROM common_passwords');
    if (existingCount[0].count > 0) {
      console.log(`Common passwords already seeded (${existingCount[0].count} entries). Skipping...`);
      return;
    }

    // Hash all common passwords
    const hashedPasswords = [];
    for (const password of commonPasswords) {
      const hash = await bcrypt.hash(password, 12);
      hashedPasswords.push({
        password_hash: hash,
        password_length: password.length
      });
    }

    // Insert in batches
    const batchSize = 100;
    for (let i = 0; i < hashedPasswords.length; i += batchSize) {
      const batch = hashedPasswords.slice(i, i + batchSize);
      const values = batch.map((p, index) => `(@${index * 2}, @${index * 2 + 1})`).join(', ');
      const params = batch.flatMap(p => [p.password_hash, p.password_length]);
      
      await AppDataSource.query(
        `INSERT INTO common_passwords (password_hash, password_length) VALUES ${values}`,
        params
      );
      
      console.log(`Inserted batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(hashedPasswords.length / batchSize)}`);
    }

    console.log(`Successfully seeded ${hashedPasswords.length} common passwords!`);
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
      console.log('Common passwords seeding completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Common passwords seeding failed:', error);
      process.exit(1);
    });
}

export { seedCommonPasswords };

