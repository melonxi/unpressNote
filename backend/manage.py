import os
from dotenv import load_dotenv

load_dotenv()  # 自动从 .env 文件中加载所有环境变量

from flask_migrate import Migrate
from backend.app import create_app
from backend.database import db
import backend.models

app = create_app()
migrate = Migrate(app, db)

if __name__ == '__main__':
    app.run()
