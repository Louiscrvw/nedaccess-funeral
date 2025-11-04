// Example: Using Entity-Driven Approach
import { AppDataSource } from '../config/typeorm.ops.entity-driven';
import { User } from '../entities/ops/User';
import { Product } from '../entities/ops/Product';
import { Application } from '../entities/ops/Application';
import { ApplicationAnswer } from '../entities/ops/ApplicationAnswer';

async function entityDrivenExample() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Entity-Driven Example: Creating and querying data...\n');

    // 1. Create a user using the entity
    const user = new User();
    user.email = 'john.doe@example.com';
    user.username = 'johndoe';
    user.passwordHash = 'hashed_password_here';
    user.roles = 'applicant';
    user.cellPhone = '+1234567890';

    const savedUser = await AppDataSource.manager.save(user);
    console.log('✅ Created user:', savedUser.id);

    // 2. Create a product using the entity
    const product = new Product();
    product.keySlug = 'personal-loan';
    product.name = 'Personal Loan';
    product.shortDescription = 'Quick personal loan for various needs';
    product.showInListing = true;
    product.isActive = true;

    const savedProduct = await AppDataSource.manager.save(product);
    console.log('✅ Created product:', savedProduct.id);

    // 3. Create an application using the entity with relations
    const application = new Application();
    application.userId = savedUser.id;
    application.productId = savedProduct.id;
    application.status = 'DRAFT';

    const savedApplication = await AppDataSource.manager.save(application);
    console.log('✅ Created application:', savedApplication.id);

    // 4. Add answers using the entity
    const answer1 = new ApplicationAnswer();
    answer1.applicationId = savedApplication.id;
    answer1.fieldKey = 'loan_amount';
    answer1.fieldValue = '50000';

    const answer2 = new ApplicationAnswer();
    answer2.applicationId = savedApplication.id;
    answer2.fieldKey = 'loan_purpose';
    answer2.fieldValue = 'home_improvement';

    await AppDataSource.manager.save([answer1, answer2]);
    console.log('✅ Created application answers');

    // 5. Query with relations using TypeORM
    const applicationWithRelations = await AppDataSource.manager
      .createQueryBuilder(Application, 'app')
      .leftJoinAndSelect('app.product', 'product')
      .leftJoinAndSelect('app.answers', 'answers')
      .where('app.id = :id', { id: savedApplication.id })
      .getOne();

    console.log('✅ Queried application with relations:');
    console.log('  Application ID:', applicationWithRelations?.id);
    console.log('  Product:', applicationWithRelations?.product.name);
    console.log('  Status:', applicationWithRelations?.status);
    console.log('  Answers:', applicationWithRelations?.answers.length);

    // 6. Update using entity
    if (applicationWithRelations) {
      applicationWithRelations.status = 'SUBMITTED';
      await AppDataSource.manager.save(applicationWithRelations);
      console.log('✅ Updated application status to SUBMITTED');

      // 7. Query all applications for a user
      const userApplications = await AppDataSource.manager
        .createQueryBuilder(Application, 'app')
        .leftJoinAndSelect('app.product', 'product')
        .where('app.userId = :userId', { userId: savedUser.id })
        .getMany();

      console.log('✅ User applications:', userApplications.length);
    }

  } catch (error) {
    console.error('❌ Error:', error);
  } finally {
    await AppDataSource.destroy();
  }
}

// Uncomment to run the example
// entityDrivenExample();
