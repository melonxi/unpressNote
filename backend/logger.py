import logging
import os
from datetime import datetime

def setup_loggers():
    log_folder = 'logs'
    if not os.path.exists(log_folder):
        os.makedirs(log_folder)

    formatter = logging.Formatter(
        '%(asctime)s - %(name)s - %(levelname)s - %(message)s'
    )

    log_file_name = f"app_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"
    file_handler = logging.FileHandler(os.path.join(log_folder, log_file_name), encoding='utf-8')
    file_handler.setLevel(logging.INFO)
    file_handler.setFormatter(formatter)

    # 配置 root logger
    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    
    # 清除所有现有的处理器
    for handler in root_logger.handlers[:]:
        root_logger.removeHandler(handler)
    
    root_logger.addHandler(file_handler)

    # 确保其他模块的 logger 不会传播到 root logger
    for module in ['app', 'database', 'routes', 'models']:
        logger = logging.getLogger(module)
        logger.propagate = False
        logger.setLevel(logging.INFO)
        
        # 清除所有现有的处理器
        for handler in logger.handlers[:]:
            logger.removeHandler(handler)
        
        logger.addHandler(file_handler)

def get_logger(module):
    return logging.getLogger(module)

# 初始化日志系统
setup_loggers()