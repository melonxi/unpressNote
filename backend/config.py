import os
from dotenv import load_dotenv

# 加载环境变量从 .env 文件
load_dotenv()

# 使用绝对路径
base_dir = os.path.abspath(os.path.dirname(__file__))
data_dir = os.path.join(os.path.dirname(base_dir), 'data')
if not os.path.exists(data_dir):
    os.makedirs(data_dir)

# 配置类，用于存储应用程序的配置参数
class Config:
    # 数据库配置
    DATABASE_URL = f'sqlite:///{os.path.join(data_dir, "mdi_note_app.db")}'
    SQLALCHEMY_DATABASE_URI = DATABASE_URL  # 添加这行
    SQLALCHEMY_TRACK_MODIFICATIONS = False  # 添加这行以禁用 Flask-SQLAlchemy 的事件系统

    # Flask 配置
    FLASK_ENV = os.getenv('FLASK_ENV', 'production')  # 从环境变量中获取Flask环境，如果没有则使用默认值
    DEBUG = os.getenv('DEBUG', 'False').lower() in ('true', '1', 't')  # 从环境变量中获取调试模式，如果没有则使用默认值
    SECRET_KEY = os.getenv('SECRET_KEY', 'default_secret_key')  # 从环境变量中获取密钥，如果没有则使用默认值

    # 日志配置
    LOG_LEVEL = os.getenv('LOG_LEVEL', 'INFO')  # 从环境变量中获取日志级别，如果没有则使用默认值

    @staticmethod
    def init_app(app):
        pass  # 初始化应用程序的方法，目前为空

# 开发环境配置类，继承自Config类
class DevelopmentConfig(Config):
    DEBUG = True  # 开发环境下的调试模式为开启状态

# 生产环境配置类，继承自Config类
class ProductionConfig(Config):
    DEBUG = False  # 生产环境下的调试模式为关闭状态

# 测试环境配置类，继承自Config类
class TestingConfig(Config):
    TESTING = True  # 测试环境下的测试模式为开启状态
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'  # 测试环境下的数据库URL为内存数据库

# 配置字典，用于根据环境选择不同的配置类
config = {
    'development': DevelopmentConfig,  # 开发环境配置
    'production': ProductionConfig,  # 生产环境配置
    'testing': TestingConfig,  # 测试环境配置
    'default': DevelopmentConfig  # 默认配置为开发环境配置
}