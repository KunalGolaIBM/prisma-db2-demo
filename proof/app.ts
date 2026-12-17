// A first program that uses Prisma ORM 8 with IBM Db2, written as any Prisma user would.
import { db } from './prisma/db.ts';

// 1. Create rows. Db2 hands back the new ids.
const ada = await db.orm.User.create({ email: 'ada@example.com', name: 'Ada' });
const linus = await db.orm.User.create({ email: 'linus@example.com', name: 'Linus' });
await db.orm.Post.create({ title: 'Hello from Prisma on Db2', content: 'It works.', authorId: ada.id });
await db.orm.Post.create({ title: 'Second post', content: null, authorId: ada.id });
await db.orm.Post.create({ title: 'Kernel notes', content: null, authorId: linus.id });
console.log('1. created users', { ada: ada.id, linus: linus.id });

// 2. Read with a relation: each user with their posts, in one query.
const users = await db.orm.User.include('posts').all();
console.log('2. users with their posts');
console.table(users.map((u) => ({ id: u.id, name: u.name, posts: u.posts.map((p) => p.title).join(' | ') })));

// 3. Filter and update.
await db.orm.Post.where({ title: 'Second post' }).update({ content: 'Edited on Db2' });
const edited = await db.orm.Post.where({ title: 'Second post' }).first();
console.log('3. updated post', { title: edited?.title, content: edited?.content });

// 4. A transaction that fails is rolled back by Db2.
await db
  .transaction(async (tx) => {
    await tx.orm.Post.create({ title: 'Never saved', content: null, authorId: linus.id });
    throw new Error('something went wrong');
  })
  .catch((e: Error) => console.log('4. transaction rolled back:', e.message));
const neverSaved = await db.orm.Post.where({ title: 'Never saved' }).first();
console.log('   "Never saved" in the database?', neverSaved ? 'yes' : 'no');

// 5. Count.
const counts = await db.orm.Post.aggregate((a) => ({ posts: a.count() }));
console.log('5. aggregate', counts);

await db.close();
