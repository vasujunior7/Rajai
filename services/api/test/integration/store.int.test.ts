import { DynamoStore } from '../../src/store/dynamo';
import { storeConformance } from '../store/conformance';

storeConformance('the store on DynamoDB', () => new DynamoStore(process.env.TABLE_NAME ?? ''));
