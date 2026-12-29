class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);

    this.name = 'AppError';
    this.statusCode = statusCode;

    Error.captureStackTrace(this, AppError);
  }
}

export default AppError;
