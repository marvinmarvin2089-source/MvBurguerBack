class ImagePersistenceService {
  constructor({ storage, database, logger = console }) {
    this.storage = storage;
    this.database = database;
    this.logger = logger;
  }

  async persist(file, save) {
    let filename;
    let transaction;
    let commitStarted = false;

    try {
      if (file) {
        filename = await this.storage.upload(file);
      }

      transaction = await this.database.transaction();

      const result = await save(filename, transaction);

      commitStarted = true;

      await transaction.commit();

      return result;
    } catch (error) {
      let safeToDelete = !transaction;

      if (transaction && !commitStarted) {
        try {
          await transaction.rollback();

          safeToDelete = true;
        } catch {
          this.logger.error(
            '[ImagePersistence] Falha no rollback.',
            { filename },
          );
        }
      }

      if (filename && safeToDelete) {
        try {
          await this.storage.delete(filename);
        } catch {
          this.logger.error(
            '[ImagePersistence] Falha na compensação.',
            { filename },
          );
        }
      } else if (filename) {
        this.logger.warn(
          '[ImagePersistence] Estado incerto. Imagem preservada.',
          { filename },
        );
      }

      throw error;
    }
  }
}

export default ImagePersistenceService;
