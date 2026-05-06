from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import scoped_session, sessionmaker
from flask import current_app, g
from logger import get_logger


logger = get_logger('database')

db = SQLAlchemy()


def get_engine():
    logger.info("获取数据库引擎")
    return create_engine(current_app.config['SQLALCHEMY_DATABASE_URI'])


def get_scoped_session():
    logger.info("创建 scoped session")
    engine = get_engine()
    return scoped_session(
        sessionmaker(autocommit=False, autoflush=False, bind=engine)
    )


def initialize_database(app):
    logger.info("初始化数据库")
    
    with app.app_context():
        # 确保所有模型都被导入
        from models import Document, Tag, Settings
        logger.info(f"导入的模型: Document, Tag, Settings")
        
        logger.info("开始创建所有表")
        db.create_all()
        logger.info("所有表创建完成")
        
        # 打印表结构
        log_table_structure(db.engine)
    
    logger.info("数据库初始化完成")


def get_db_session():
    if 'db_session' not in g:
        logger.info("创建新的数据库会话")
        g.db_session = get_scoped_session()
    return g.db_session


def close_db_session(exception=None):
    db_session = g.pop('db_session', None)
    if db_session is not None:
        logger.info("关闭数据库会话")
        db_session.remove()


def setup_database(app):
    logger.info("设置数据库")
    initialize_database(app)
    app.teardown_appcontext(close_db_session)
    logger.info("数据库设置完成")


def log_table_structure(engine):
    logger.info("打印数据库表结构：")
    inspector = inspect(engine)
    table_names = inspector.get_table_names()
    
    if not table_names:
        logger.warning("数据库中没有找到任何表")
        return
    
    for table_name in table_names:
        logger.info(f"表名: {table_name}")
        columns = inspector.get_columns(table_name)
        for column in columns:
            logger.info(f"  列名: {column['name']}, 类型: {column['type']}")
        
        pk = inspector.get_pk_constraint(table_name)
        logger.info(f"  主键: {pk['constrained_columns']}")
        
        foreign_keys = inspector.get_foreign_keys(table_name)
        if foreign_keys:
            logger.info("  外键:")
            for fk in foreign_keys:
                logger.info(
                    f"    {fk['constrained_columns']} -> "
                    f"{fk['referred_table']}.{fk['referred_columns']}"
                )
        logger.info("------------------------")
