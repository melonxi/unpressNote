# app.py
import os
from flask import Flask
from flask_cors import CORS
from database import setup_database, db
from logger import get_logger
from config import config
from error_handlers import register_error_handlers

def create_app(config_name=None):
    if config_name is None:
        config_name = os.getenv('FLASK_CONFIG', 'default')

    app = Flask(__name__)
    app.config.from_object(config[config_name])
    config[config_name].init_app(app)

    logger = get_logger('app')

    logger.info(f"开始创建应用，使用配置: {config_name}")
    logger.info(f"数据库 URI: {app.config['SQLALCHEMY_DATABASE_URI']}")

    CORS(app)
    logger.info("CORS 初始化完成")
    
    db.init_app(app)
    logger.info("SQLAlchemy 初始化完成")
    
    with app.app_context():
        # 确保所有模型都被导入
        from models import Tag, document_tag, Document, Settings
        
        # 创建所有表
        db.create_all()
        # 移除这行: db.session.commit()
        logger.info("所有数据库表创建完成")

        # 验证表是否存在
        from sqlalchemy import inspect
        inspector = inspect(db.engine)
        tables = inspector.get_table_names()
        logger.info(f"数据库中的表: {tables}")

    setup_database(app)
    logger.info("数据库设置完成")

    from routes import document_routes, settings_routes, tag_routes
    app.register_blueprint(document_routes, url_prefix='/api/documents')
    app.register_blueprint(settings_routes, url_prefix='/api/settings')
    app.register_blueprint(tag_routes, url_prefix='/api/tags')
    logger.info("所有路由注册完成")

    register_error_handlers(app)
    logger.info("错误处理器注册完成")

    logger.info("应用创建成功，准备启动")
    return app

if __name__ == '__main__':
    app = create_app('development')
    main_logger = get_logger('app')  # 获取主程序的 logger
    main_logger.info("应用启动中...")
    app.run(debug=app.config['DEBUG'], use_reloader=False)
