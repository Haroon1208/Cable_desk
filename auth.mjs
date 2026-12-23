import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdirSync} from 'node:fs';
import path from 'node:path';

const derive=promisify(scrypt);
const hashToken=token=>createHash('sha256').update(token).digest('hex');
export const SECURITY_QUESTIONS=[
  {id:'q1',label:"What is your mother's name?"},
  {id:'q2',label:'What was your first school?'},
  {id:'q3',label:'What is your home village or area?'},
  {id:'q4',label:'What is your favourite food?'},
  {id:'q5',label:'What was your first job?'},
  {id:'q6',label:"What is your best friend's name?"},
];
const normalizeAnswer=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').toLowerCase():'';
export class AuthError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
export function createAuth(directory){
  mkdirSync(directory,{recursive:true});
  const db=new DatabaseSync(path.join(directory,'auth.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS owner (
      id INTEGER PRIMARY KEY CHECK(id = 1), name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  db.exec('PRAGMA busy_timeout = 3000');
  // Older local databases predate password recovery, so add the columns in place.
  const ownerColumns=db.prepare('PRAGMA table_info(owner)').all().map(column=>column.name);
  for(const [column,definition] of [
    ['security_question','TEXT'],
    ['security_answer_salt','TEXT'],
    ['security_answer_hash','TEXT'],
  ])if(!ownerColumns.includes(column))db.exec(`ALTER TABLE owner ADD COLUMN ${column} ${definition}`);
  const attempts=new Map();
  const publicUser=row=>row?{id:row.id,name:row.name,email:row.email}:null;
  function owner(){return db.prepare('SELECT * FROM owner WHERE id = 1').get();}
  function tokenFrom(req){
    return req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('cabledesk_session='))?.slice('cabledesk_session='.length)||'';
  }
  function user(req){
    const token=tokenFrom(req);
    if(!/^[a-f0-9]{64}$/.test(token))return null;
    const session=db.prepare('SELECT owner_id FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hashToken(token),Date.now());
    return session?publicUser(owner()):null;
  }
  function cookie(token,maxAge){
    return `cabledesk_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.AUTH_SECURE_COOKIE==='1'?'; Secure':''}`;
  }
  function startSession(remember=false){
    const token=randomBytes(32).toString('hex'),seconds=remember?30*86400:86400;
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions(token_hash,owner_id,expires_at) VALUES(?,1,?)').run(hashToken(token),Date.now()+seconds*1000);
    return cookie(token,seconds);
  }
  async function register(data){
    if(owner())throw new AuthError(403,'An owner account already exists. Please sign in.');
    const name=typeof data.name==='string'?data.name.trim():'';
    const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
    const password=typeof data.password==='string'?data.password:'';
    if(name.length<2||name.length>80)throw new AuthError(400,'Enter your name (2–80 characters).');
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new AuthError(400,'Enter a valid email address.');
    if(password.length<10||password.length>128)throw new AuthError(400,'Use a password with 10–128 characters.');
    const question=typeof data.securityQuestion==='string'?data.securityQuestion:'';
    const answer=normalizeAnswer(data.securityAnswer);
    if(!SECURITY_QUESTIONS.some(item=>item.id===question))throw new AuthError(400,'Choose a security question.');
    if(answer.length<2||answer.length>80)throw new AuthError(400,'Answer your security question (2–80 characters).');
    const salt=randomBytes(16).toString('hex');
    const hash=await derive(password,salt,64);
    const answerSalt=randomBytes(16).toString('hex');
    const answerHash=await derive(answer,answerSalt,64);
    // Single-row constraint also prevents two simultaneous owner registrations.
    if(owner())throw new AuthError(403,'An owner account already exists. Please sign in.');
    db.prepare('INSERT INTO owner(id,name,email,salt,password_hash,security_question,security_answer_salt,security_answer_hash) VALUES(1,?,?,?,?,?,?,?)')
      .run(name,email,salt,hash.toString('hex'),question,answerSalt,answerHash.toString('hex'));
    return {user:publicUser(owner()),cookie:startSession()};
  }
  async function login(data,ip){
    const now=Date.now();
    for(const [key,value] of attempts)if(value.until<=now)attempts.delete(key);
    const limit=attempts.get(ip)||{count:0,until:now+15*60000};
    if(limit.count>=8)throw new AuthError(429,'Too many sign-in attempts. Please try again after 15 minutes.');
    limit.count++;attempts.set(ip,limit);
    const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
    const password=typeof data.password==='string'&&data.password.length<=128?data.password:'';
    const row=owner();
    const computed=await derive(password,row?.salt||'unregistered-owner',64);
    const expected=row?Buffer.from(row.password_hash,'hex'):Buffer.alloc(64);
    if(!row||!timingSafeEqual(computed,expected)||email!==row.email)throw new AuthError(401,'Email or password is incorrect.');
    attempts.delete(ip);
    return {user:publicUser(row),cookie:startSession(data.remember===true)};
  }
  function logout(req){
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(tokenFrom(req)));
    return cookie('',0);
  }
  // Two-step recovery: send only the email to reveal the question, then verify
  // the answer together with the new password.
  async function resetPassword(data,ip){
    const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
    const row=owner();
    const question=SECURITY_QUESTIONS.find(item=>item.id===row?.security_question);
    const protectedAnswer=question&&/^[a-f0-9]{128}$/.test(row.security_answer_hash||'');
    if(!row||email!==row.email)throw new AuthError(400,'That email does not match this workspace.');
    if(!protectedAnswer)throw new AuthError(400,'No security question is set for this account. Run Reset Password.cmd in the CableDesk folder instead.');
    const verifying=typeof data.answer==='string'&&typeof data.password==='string';
    if(!verifying)return {question:{id:question.id,label:question.label}};
    const now=Date.now();
    for(const [key,value] of attempts)if(value.until<=now)attempts.delete(key);
    const key=`reset:${ip}`;
    const limit=attempts.get(key)||{count:0,until:now+15*60000};
    if(limit.count>=8)throw new AuthError(429,'Too many reset attempts. Please try again after 15 minutes.');
    limit.count++;attempts.set(key,limit);
    const answer=normalizeAnswer(data.answer);
    const computed=await derive(answer,row.security_answer_salt,64);
    if(!timingSafeEqual(computed,Buffer.from(row.security_answer_hash,'hex')))throw new AuthError(401,'Security answer is incorrect.');
    if(data.password.length<10||data.password.length>128)throw new AuthError(400,'Use a password with 10–128 characters.');
    const salt=randomBytes(16).toString('hex');
    const hash=await derive(data.password,salt,64);
    db.prepare('UPDATE owner SET salt = ?, password_hash = ? WHERE id = 1').run(salt,hash.toString('hex'));
    db.prepare('DELETE FROM sessions').run();
    attempts.delete(key);
    return {ok:true};
  }
  return {
    user,register,login,logout,resetPassword,
    registrationOpen:()=>!owner(),
    state:()=>({registrationOpen:!owner(),securityQuestions:SECURITY_QUESTIONS}),
    ownerProfile:()=>{
      const row=owner();
      return row?{name:row.name,email:row.email,securityQuestion:row.security_question||null}:null;
    },
    // Local-only recovery used by Reset Password.cmd; no session or answer needed
    // because the script already runs on this computer with access to the database.
    async recover(data){
      const row=owner();
      if(!row)throw new AuthError(404,'No owner account exists yet. Open the app and register first.');
      const email=typeof data.email==='string'&&data.email.trim()?data.email.trim().toLowerCase():row.email;
      if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new AuthError(400,'Enter a valid email address.');
      const password=typeof data.password==='string'?data.password:'';
      if(password.length<10||password.length>128)throw new AuthError(400,'Use a password with 10–128 characters.');
      const question=SECURITY_QUESTIONS.some(item=>item.id===data.securityQuestion)?data.securityQuestion:row.security_question;
      const answer=normalizeAnswer(data.securityAnswer);
      if(!SECURITY_QUESTIONS.some(item=>item.id===question))throw new AuthError(400,'Choose a security question.');
      if(answer.length<2||answer.length>80)throw new AuthError(400,'Answer your security question (2–80 characters).');
      const salt=randomBytes(16).toString('hex');
      const hash=await derive(password,salt,64);
      const answerSalt=randomBytes(16).toString('hex');
      const answerHash=await derive(answer,answerSalt,64);
      db.prepare('UPDATE owner SET email = ?, salt = ?, password_hash = ?, security_question = ?, security_answer_salt = ?, security_answer_hash = ? WHERE id = 1')
        .run(email,salt,hash.toString('hex'),question,answerSalt,answerHash.toString('hex'));
      db.prepare('DELETE FROM sessions').run();
      return {email};
    },
    close:()=>db.close(),
  };
}
