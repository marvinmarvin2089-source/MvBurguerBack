
import StorageService from './StorageService.js';
import { demoStorage, demoUrl } from './DemoImages.js';

const LEGACY_ORIGINS = new Set([
  'http://localhost:3001',
  'http://127.0.0.1:3001',
]);

const LEGACY_PREFIX = '/products-files/';

const SAFE_FILENAME =
  /^[a-z0-9][a-z0-9._ -]{0,249}\.(jpg|jpeg|png|webp)$/i;

class OrderImageService {
  resolveUrl(value) {
    if (demoStorage) {
      return typeof value === 'string' && value.startsWith('/demo-images/')
        ? demoUrl(value.slice('/demo-images/'.length))
        : null;
    }
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value !== value.trim() ||
      /[\\\p{Cc} ]/u.test(value)
    ) {
      return null;
    }

    try {
      const url = new URL(value);

      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.href !== value
      ) {
        return null;
      }

      const storageReference = new URL(
        StorageService.getPublicUrl('reference.png'),
      );

      const storagePrefix =
        storageReference.pathname.slice(
          0,
          -'reference.png'.length,
        );

      let encodedFilename;

      if (
        LEGACY_ORIGINS.has(url.origin) &&
        url.pathname.startsWith(LEGACY_PREFIX)
      ) {
        encodedFilename = url.pathname.slice(
          LEGACY_PREFIX.length,
        );
      } else if (
        url.origin === storageReference.origin &&
        url.pathname.startsWith(storagePrefix)
      ) {
        encodedFilename = url.pathname.slice(
          storagePrefix.length,
        );
      } else {
        return null;
      }

      const filename = decodeURIComponent(encodedFilename);

      if (
        !SAFE_FILENAME.test(filename) ||
        filename.includes('..')
      ) {
        return null;
      }

      return StorageService.getPublicUrl(filename);
    } catch {
      return null;
    }
  }

  normalizeProducts(products) {
    if (!Array.isArray(products)) {
      return products;
    }

    return products.map((product) => {
      if (
        !product ||
        typeof product !== 'object' ||
        Array.isArray(product)
      ) {
        return product;
      }

      return {
        ...product,
        url: this.resolveUrl(product.url),
      };
    });
  }
}

export default new OrderImageService();
