import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import images from '../../../demo/images.json' with { type: 'json' };
import { storageBucket, storageClient } from '../../config/storage.js';

export const demoStorage = storageBucket === 'mv-burguer-demo-images';
const files = new Set(Object.values(images).map(hash => `${hash}.png`));
export const demoUrl = key => files.has(key) ? `/demo-images/${key}` : null;

// Keep temporary signatures out of order snapshots and browser storage.
export async function redirectDemoImage(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const Key = req.params.key;
  if (!demoStorage || !files.has(Key)) return res.sendStatus(404);
  try {
    const url = await getSignedUrl(storageClient,
      new GetObjectCommand({ Bucket: storageBucket, Key }),
      { expiresIn: 900 });
    return res.redirect(302, url);
  } catch {
    return res.sendStatus(503);
  }
}
