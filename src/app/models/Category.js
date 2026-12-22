import Sequelize, { Model } from 'sequelize';
import StorageService from '../services/StorageService.js';

class Category extends Model {
  static init(sequelize) {
    super.init(
      {
        name: Sequelize.STRING,
        path: Sequelize.STRING,
        url: {
          type: Sequelize.VIRTUAL,
          get() {
            return StorageService.getPublicUrl(this.path);
          },
        },
      },
      {
        sequelize,
        tableName: 'categories',
        timestamps: true,
        underscored: true,
      },
    );

    return this;
  }
}

export default Category;