# routes/settings_routes.py
from flask import Blueprint, request, jsonify
from models import Settings
from database import get_db_session
from logger import get_logger

logger = get_logger('routes')

settings_routes = Blueprint('settings_routes', __name__)

@settings_routes.route('/', methods=['GET'])
def get_settings():
    logger.info("开始获取应用设置")
    db_session = get_db_session()
    settings = db_session.query(Settings).first()
    logger.info("成功获取应用设置，返回结果")
    return jsonify(settings.to_dict()), 200

@settings_routes.route('/', methods=['PUT'])
def update_settings():
    logger.info("开始更新应用设置")
    data = request.json
    db_session = get_db_session()
    settings = db_session.query(Settings).first()
    if settings:
        settings.theme = data.get('theme', settings.theme)
        db_session.commit()
        logger.info("成功更新应用设置，返回更新后的结果")
    else:
        logger.warning("更新失败：应用设置不存在")
        return jsonify({
            'error': {
                'code': 'SETTINGS_NOT_FOUND',
                'message': 'Settings not found'
            }
        }), 404
    return jsonify(settings.to_dict()), 200
