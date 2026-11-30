import { DynamoDb, ssmAllowlist, toLambda } from '@gravity/shared/aws';
import { buildCleaningRouter } from './router.js';

export const handler = toLambda(buildCleaningRouter({ db: new DynamoDb(), table: process.env.TABLE!, allowlist: ssmAllowlist() }));
