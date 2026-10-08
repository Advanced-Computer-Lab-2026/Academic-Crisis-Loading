import bcrypt from 'bcryptjs';

const hash = await bcrypt.hash('Test123', 12);

console.log(hash);