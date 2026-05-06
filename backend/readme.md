
## 后端项目指南

### 目录

1. [概述](#概述)
2. [环境准备](#环境准备)
   - [安装依赖](#安装依赖)
   - [配置环境变量](#配置环境变量)
3. [项目结构](#项目结构)
4. [配置文件](#配置文件)
5. [日志记录](#日志记录)
6. [数据库设置](#数据库设置)
   - [表结构](#表结构)
7. [启动应用](#启动应用)
8. [路由与接口文档](#路由与接口文档)
   - [Tag 路由](#tag-路由)
   - [Document 路由](#document-路由)

---

### 概述

本项目是一个基于 Flask 的后端应用，用于管理文档和标签。应用程序支持标签的创建、查询、更新、软删除和硬删除。文档的处理包括添加、更新、软删除、硬删除，以及文档与标签的关联。

---

### 环境准备

#### 安装依赖

通过 `pip` 安装依赖：

```sh
pip install -r requirements.txt
```

#### 配置环境变量

创建一个 `.env` 文件，并添加以下变量：

```env
FLASK_CONFIG=development
DEBUG=True
SECRET_KEY=your_secret_key
LOG_LEVEL=INFO
```

---

### 项目结构

```plaintext
ai-note/
├── 0.1/
│   ├── aidoc/
│   │   ├── backend/
│   │   │   ├── models/
│   │   │   │   ├── document.py
│   │   │   │   ├── tag.py
│   │   │   ├── routes/
│   │   │   │   ├── tag_routes.py
│   │   │   │   ├── document_routes.py
│   │   │   ├── database.py
│   │   │   ├── error_handlers.py
│   │   │   ├── logger.py
│   │   │   ├── config.py
│   │   │   ├── app.py
│   │   ├── data/
│   │   ├── logs/
├── requirements.txt
```

---

### 配置文件

配置文件位于 `backend/config.py`。主要保存数据库连接、应用程序模式、调试模式、密钥等配置信息。

- **配置类**

  - `Config`: 基础配置类
  - `DevelopmentConfig`: 开发环境配置
  - `ProductionConfig`: 生产环境配置
  - `TestingConfig`: 测试环境配置

  ```python
  class Config:
      DATABASE_URL = f'sqlite:///{os.path.join(data_dir, "mdi_note_app.db")}'
      SQLALCHEMY_DATABASE_URI = DATABASE_URL
      SQLALCHEMY_TRACK_MODIFICATIONS = False
      FLASK_ENV = os.getenv('FLASK_ENV', 'production')
      DEBUG = os.getenv('DEBUG', 'False').lower() in ('true', '1', 't')
      SECRET_KEY = os.getenv('SECRET_KEY', 'default_secret_key')
      LOG_LEVEL = os.getenv('LOG_LEVEL', 'INFO')

      @staticmethod
      def init_app(app):
          pass

  class DevelopmentConfig(Config):
      DEBUG = True

  class ProductionConfig(Config):
      DEBUG = False

  class TestingConfig(Config):
      TESTING = True
      SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'

  config = {
      'development': DevelopmentConfig,
      'production': ProductionConfig,
      'testing': TestingConfig,
      'default': DevelopmentConfig
  }
  ```

---

### 日志记录

日志记录配置在 `backend/logger.py` 中，包括日志级别、日志格式和日志文件位置。

- **常用函数**
  - `setup_loggers()`: 初始化日志记录设置。
  - `get_logger(module)`: 获取某一模块的日志记录器。

---

### 数据库设置

数据库处理逻辑位于 `backend/database.py` 文件。主要负责数据库连接、会话创建与关闭、数据库初始化等功能。

- **常用函数**
  - `get_db_session()`: 获取当前请求的数据库会话。
  - `close_db_session()`: 关闭数据库会话。
  - `initialize_database(app)`: 初始化数据库。
  - `setup_database(app)`: 设置数据库并初始化。

#### 表结构

##### Documents 表

该表储存文档的基本信息及其层次结构。

```python
class Document(db.Model):
    __tablename__ = 'documents'

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100), nullable=False, index=True, unique=True)
    content = db.Column(db.String(10000), nullable=True)
    parent_id = db.Column(db.Integer, db.ForeignKey('documents.id'), index=True)
    level = db.Column(db.Integer, nullable=False, default=0)
    path = db.Column(db.String(255), nullable=False, default='', index=True)
    order = db.Column(db.Integer, nullable=False, default=0)
    version = db.Column(db.Integer, nullable=False, default=1)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    is_deleted = db.Column(db.Boolean, nullable=False, default=False, index=True)
    is_pinned = db.Column(db.Boolean, nullable=False, default=False, index=True)
    is_archived = db.Column(db.Boolean, nullable=False, default=False, index=True)
    tags = db.relationship("Tag", secondary=document_tag, back_populates="documents")
    children = db.relationship("Document", backref=db.backref("parent", remote_side=[id]), lazy='selectin', cascade="all, delete-orphan")
```

**字段解释**:

- `id`: 文档的唯一标识符，自动递增的整数型主键。
- `title`: 文档的标题，字符串类型，最大长度 100 字符，不能为空且唯一。
- `content`: 文档的内容，字符串类型，最大长度 10000 字符，可以为空。
- `parent_id`: 父文档的标识符，外键指向 self-referencing 关系，即指向 documents 表中的其他文档的 `id`。用于建立文档的层次结构。
- `level`: 文档在层次结构中的级别，整数类型，默认为 0。
- `path`: 文档的路径，以 `/` 分隔的字符串类型，用于表示文档在层次结构中的位置。
- `order`: 文档在同一层级中的排序顺序，整数类型，默认为 0。
- `version`: 文档的版本，整数类型，默认为 1。
- `created_at`: 文档的创建时间，日期时间类型，默认为当前时间。
- `updated_at`: 文档的更新时间，日期时间类型，在更新时自动设置为当前时间。
- `is_deleted`: 标记文档是否被软删除，布尔类型，默认值为 False。
- `is_pinned`: 标记文档是否被固定，布尔类型，默认值为 False。
- `is_archived`: 标记文档是否被归档，布尔类型，默认值为 False。
- `tags`: 文档与标签的多对多关系，使用 `document_tag` 联合表进行关联，返回关联的标签列表。
- `children`: 文档的子文档集合，返回与当前文档相关联的所有子文档。

---

##### Tags 表

该表储存标签的信息及其层次结构。

```python
class Tag(db.Model):
    __tablename__ = 'tags'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(50), nullable=False, unique=True, index=True)
    description = db.Column(db.String(200), nullable=True)
    color = db.Column(db.String(7), nullable=True)
    parent_id = db.Column(db.Integer, db.ForeignKey('tags.id'), nullable=True)
    usage_count = db.Column(db.Integer, default=0, nullable=False)
    is_deleted = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    last_usage_update = db.Column(db.DateTime, nullable=True)
    documents = relationship('Document', secondary=document_tag, back_populates='tags')
    parent = relationship('Tag', remote_side=[id], backref=db.backref('children', lazy='dynamic'))
```

**字段解释**:

- `id`: 标签的唯一标识符，自动递增的整数型主键。
- `name`: 标签的名称，字符串类型，最大长度 50 字符，不能为空且唯一。
- `description`: 标签的描述，字符串类型，最大长度 200 字符，可以为空。
- `color`: 标签的颜色，字符串类型，存储 HEX 颜色代码，最大长度 7 字符，可以为空。
- `parent_id`: 父标签的标识符，外键指向 self-referencing 关系，即指向 tags 表中的其他标签的 `id`。用于建立标签的层次结构。
- `usage_count`: 标签的使用计数，整数类型，默认值为 0。
- `is_deleted`: 标记标签是否被软删除，布尔类型，默认值为 False。
- `created_at`: 标签的创建时间，日期时间类型，默认为当前时间。
- `updated_at`: 标签的更新时间，日期时间类型，在更新时自动设置为当前时间。
- `last_usage_update`: 上次使用计数更新的时间，日期时间类型，可以为空。
- `documents`: 标签与文档的多对多关系，使用 document_tag 联合表进行关联，返回关联的文档列表。
- `parent`: 父标签关系，self-referencing 关系，用于获取当前标签的父标签。
- `children`: 子标签集合，返回与当前标签相关联的所有子标签。

---

##### document_tag 表（多对多关系表）

该表用于建立文档与标签之间的多对多关系。

```python
document_tag = db.Table('document_tag',
    db.Column('document_id', db.Integer, db.ForeignKey('documents.id'), primary_key=True),
    db.Column('tag_id', db.Integer, db.ForeignKey('tags.id'), primary_key=True)
)
```

**字段解释**:

- `document_id`: 文档的标识符，外键指向 documents 表中的 `id`。
- `tag_id`: 标签的标识符，外键指向 tags 表中的 `id`。

---

### 启动应用

在 `backend/app.py` 中创建并配置 Flask 应用程序，路径配置以及错误处理均在此完成。

1. **配置蓝图**

   ```python
   from routes import document_routes, tag_routes
   app.register_blueprint(document_routes, url_prefix='/api/documents')
   app.register_blueprint(tag_routes, url_prefix='/api/tags')
   ```
2. **启动应用**

   ```sh
   python backend/app.py
   ```

---

### 路由与接口文档

#### Tag 路由

1. **获取所有标签**

   - **方法**: GET
   - **路径**: `/api/tags/`
   - **描述**: 获取所有未删除标签
   - **响应**:
     ```json
     [
         {
             "id": 1,
             "name": "Tag 1",
             "description": "This is tag 1",
             "color": "#FFFFFF",
             "parent_id": null,
             "usage_count": 5,
             "is_deleted": false,
             "created_at": "2022-12-01T00:00:00Z",
             "updated_at": "2022-12-01T00:00:00Z",
             "last_usage_update": "2022-12-01T00:00:00Z"
         }
     ]
     ```
2. **添加标签**

   - **方法**: POST
   - **路径**: `/api/tags/`
   - **描述**: 添加新的标签
   - **请求体**:
     ```json
     {
         "name": "Tag 1",
         "description": "This is tag 1",
         "color": "#FFFFFF",
         "parent_id": null
     }
     ```
   - **响应**:
     ```json
     {
         "id": 1,
         "name": "Tag 1",
         "description": "This is tag 1",
         "color": "#FFFFFF",
         "parent_id": null,
         "usage_count": 0,
         "is_deleted": false,
         "created_at": "2022-12-01T00:00:00Z",
         "updated_at": "2022-12-01T00:00:00Z"
     }
     ```
3. **更新标签**

   - **方法**: PUT
   - **路径**: `/api/tags/<int:tag_id>`
   - **描述**: 更新指定ID的标签
   - **请求体**:
     ```json
     {
         "name": "Updated Tag Name",
         "description": "Updated description",
         "color": "#123456"
     }
     ```
   - **响应**:
     ```json
     {
         "id": 1,
         "name": "Updated Tag Name",
         "description": "Updated description",
         "color": "#123456",
         "parent_id": null,
         "usage_count": 5,
         "is_deleted": false,
         "created_at": "2022-12-01T00:00:00Z",
         "updated_at": "2022-12-01T00:00:00Z",
         "last_usage_update": "2022-12-01T00:00:00Z"
     }
     ```
4. **软删除标签**

   - **方法**: DELETE
   - **路径**: `/api/tags/<int:tag_id>`
   - **描述**: 软删除指定ID的标签
   - **响应**:
     ```json
     {
         "message": "Tag successfully soft deleted"
     }
     ```
5. **硬删除标签**

   - **方法**: DELETE
   - **路径**: `/api/tags/<int:tag_id>/hard_delete`
   - **描述**: 硬删除指定ID的标签
   - **响应**:
     ```json
     {
         "message": "Tag successfully hard deleted"
     }
     ```
6. **从所有文档中移除标签**

   - **方法**: DELETE
   - **路径**: `/api/tags/<int:tag_id>/remove_from_documents`
   - **描述**: 从所有与其关联的文档中移除标签
   - **响应**:
     ```json
     {
         "message": "Tag removed from all documents and deleted"
     }
     ```
7. **搜索标签**

   - **方法**: GET
   - **路径**: `/api/tags/search`
   - **描述**: 根据指定的查询条件搜索标签
   - **参数**:
     - `q`: 查询字符串
   - **响应**:
     ```json
     [
         {
             "id": 1,
             "name": "Tag 1",
             "description": "This is tag 1",
             "color": "#FFFFFF",
             "parent_id": null,
             "usage_count": 5,
             "is_deleted": false,
             "created_at": "2022-12-01T00:00:00Z",
             "updated_at": "2022-12-01T00:00:00Z",
             "last_usage_update": "2022-12-01T00:00:00Z"
         }
     ]
     ```
8. **获取标签统计信息**

   - **方法**: GET
   - **路径**: `/api/tags/statistics`
   - **描述**: 获取标签的统计数据
   - **响应**:
     ```json
     [
         {
             "id": 1,
             "name": "Tag 1",
             "usage_count": 5,
             "last_usage_update": "2022-12-01T00:00:00Z"
         }
     ]
     ```
9. **更新所有标签的使用计数**

   - **方法**: POST
   - **路径**: `/api/tags/update_statistics`
   - **描述**: 更新所有标签的使用计数
   - **响应**:
     ```json
     {
         "message": "All tag usage counts updated successfully"
     }
     ```

---

#### Document 路由

1. **获取所有文档**

   - **方法**: GET
   - **路径**: `/api/documents/`
   - **描述**: 获取所有文档
   - **响应**:
     ```json
     [
         {
             "id": 1,
             "title": "Document 1",
             "content": "Content of document 1",
             "parent_id": null,
             "level": 0,
             "path": "",
             "order": 0,
             "created_at": "2022-12-01T00:00:00Z",
             "updated_at": "2022-12-01T00:00:00Z",
             "is_deleted": false,
             "tags": [],
             "version": 1,
             "is_pinned": false,
             "is_archived": false,
             "children": []
         }
     ]
     ```
2. **添加文档**

   - **方法**: POST
   - **路径**: `/api/documents/`
   - **描述**: 添加新的文档
   - **请求体**:
     ```json
     {
         "title": "Document 1",
         "content": "Content of document 1",
         "parent_id": null,
         "order": 0,
         "is_pinned": false,
         "is_archived": false,
         "tags": ["Tag 1"]
     }
     ```
   - **响应**:
     ```json
     {
         "id": 1,
         "title": "Document 1",
         "content": "Content of document 1",
         "parent_id": null,
         "level": 0,
         "path": "/1",
         "order": 0,
         "created_at": "2022-12-01T00:00:00Z",

     ```
