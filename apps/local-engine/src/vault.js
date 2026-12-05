import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const dataDir=process.env.AAOS_DATA_DIR||path.join(os.homedir(),'.aaos');
const keyPath=path.join(dataDir,'vault.key');
const vaultPath=path.join(dataDir,'credentials.enc');
fs.mkdirSync(dataDir,{recursive:true});
function key(){if(!fs.existsSync(keyPath))fs.writeFileSync(keyPath,crypto.randomBytes(32),{mode:0o600});const value=fs.readFileSync(keyPath);if(value.length!==32)throw new Error('Credential vault key is invalid');return value;}
function read(){if(!fs.existsSync(vaultPath))return {};const envelope=JSON.parse(fs.readFileSync(vaultPath,'utf8'));const decipher=crypto.createDecipheriv('aes-256-gcm',key(),Buffer.from(envelope.iv,'base64'));decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data,'base64')),decipher.final()]).toString('utf8'));}
function write(value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);const temp=vaultPath+'.tmp';fs.writeFileSync(temp,JSON.stringify({iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')}),{mode:0o600});fs.renameSync(temp,vaultPath);}
export function putSecret(provider,value){const all=read();all[provider]={...(all[provider]||{}),...value,updatedAt:new Date().toISOString()};write(all);return true;}
export function getSecret(provider){return read()[provider]||null;}
export function deleteSecret(provider){const all=read();delete all[provider];write(all);}
export function listSecrets(){return Object.entries(read()).map(([provider,value])=>({provider,connected:Boolean(value.accessToken||value.apiKey||value.connectionString),updatedAt:value.updatedAt||null,account:value.account||value.team||value.email||null,scopes:value.scopes||[]}));}
