import 'dotenv/config';
import mongoose from 'mongoose';
const uri=process.env.MONGODB_URI||'mongodb://127.0.0.1:27018/chatweb?replicaSet=rs0&directConnection=true';
const url=new URL(uri);const connection=await mongoose.createConnection(`mongodb://${url.host}/?directConnection=true`,{serverSelectionTimeoutMS:5000}).asPromise();
try{await connection.db.admin().command({replSetInitiate:{_id:'rs0',members:[{_id:0,host:url.host}]}});console.log('Replica set initialized')}catch(error){if(error.codeName!=='AlreadyInitialized')throw error;console.log('Replica set already initialized')}finally{await connection.close()}
