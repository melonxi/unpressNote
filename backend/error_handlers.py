from flask import jsonify
from sqlalchemy.exc import SQLAlchemyError
from marshmallow import ValidationError
from logger import get_logger

logger = get_logger('error_handlers')

def register_error_handlers(app):
    @app.errorhandler(SQLAlchemyError)
    def handle_database_error(error):
        logger.error(f"Database error: {str(error)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'A database error occurred',
                'details': str(error)
            }
        }), 500

    @app.errorhandler(ValidationError)
    def handle_validation_error(error):
        return jsonify({
            'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Invalid input data',
                'details': error.messages
            }
        }), 400

    @app.errorhandler(404)
    def handle_not_found(error):
        return jsonify({
            'error': {
                'code': 'NOT_FOUND',
                'message': 'The requested resource was not found'
            }
        }), 404

    @app.errorhandler(Exception)
    def handle_generic_error(error):
        logger.error(f"Unexpected error: {str(error)}")
        return jsonify({
            'error': {
                'code': 'INTERNAL_SERVER_ERROR',
                'message': 'An unexpected error occurred',
                'details': str(error)
            }
        }), 500