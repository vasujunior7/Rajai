import { MemoryStore } from '../../src/store/memory';
import { storeConformance } from '../store/conformance';

storeConformance('the store in memory', () => new MemoryStore());
