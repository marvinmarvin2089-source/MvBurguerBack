
require('dotenv').config();
require('./demo.cjs').validateMode(process.env);

const isProduction = process.env.NODE_ENV === 'production';

module.exports = {
  dialect: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,

  ...(isProduction && {
    dialectOptions: {
      ssl: {
        require: true,
        rejectUnauthorized: true,
      },
    },
  }),

  define: {
    timestamps: true,
    underscored: true,
    underscoredAll: true,
  },
};
