import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { storageBucket, storageClient } from './storage.js';
import images from '../../demo/images.json' with { type: 'json' };

export async function verifyDemoTargets(connection) {
  const [[identity]] = await connection.query(
    "SELECT current_setting('neon.project_id', true) AS project, current_user AS role_name",
  );
  if (identity.project !== 'young-glade-21250832' || identity.role_name !== 'mv_demo_api') {
    throw new Error('Destino da demonstração inválido.');
  }
  await storageClient.send(new HeadObjectCommand({
    Bucket: storageBucket, Key: `${images.bacon}.png`,
  }));
}
