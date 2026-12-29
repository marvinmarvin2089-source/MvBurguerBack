import 'dotenv/config';
import config from './demo.cjs';

export const demoMode = config.validateMode(process.env);
