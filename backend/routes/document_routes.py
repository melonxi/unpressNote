# routes/document_routes.py
from flask import Blueprint, request, jsonify
from models import Document, Tag
from database import get_db_session, db
from logger import get_logger
from marshmallow import Schema, fields, validate
from sqlalchemy import or_

logger = get_logger('routes')

document_routes = Blueprint('document_routes', __name__)


class DocumentSchema(Schema):
    id = fields.Int(dump_only=True)
    title = fields.Str(required=True, validate=validate.Length(min=1, max=200))
    content = fields.Str(allow_none=True)  # 修改为允许为空
    parent_id = fields.Int(allow_none=True)
    level = fields.Int(dump_only=True)
    path = fields.Str(dump_only=True)
    order = fields.Int()
    version = fields.Int(dump_only=True)
    is_deleted = fields.Bool(dump_only=True)
    is_pinned = fields.Bool()
    is_archived = fields.Bool()
    created_at = fields.DateTime(dump_only=True)
    updated_at = fields.DateTime(dump_only=True)
    tags = fields.List(fields.Str(), allow_none=True)  # 修改为允许为空

document_schema = DocumentSchema()
documents_schema = DocumentSchema(many=True)


@document_routes.route('/', methods=['GET'])
def get_documents():
    logger.info("获取所有文档")
    db_session = get_db_session()
    documents = db_session.query(Document).all()
    result = [doc.to_dict() for doc in documents]
    logger.info(f"成功获取 {len(documents)} 个文档")
    return jsonify(result), 200


@document_routes.route('/', methods=['POST'])
def add_document():
    logger.info("开始添加新文档")
    data = request.json
    errors = document_schema.validate(data)
    if errors:
        logger.error(f"文档验证错误: {errors}")
        return jsonify({
            'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Invalid input data',
                'details': errors
            }
        }), 400
    
    db_session = get_db_session()
    
    try:
        # 设置默认值
        parent_id = data.get('parent_id')
        parent = None
        if parent_id:
            parent = db_session.query(Document).get(parent_id)
            if not parent:
                logger.error(f"父文档不存在: {parent_id}")
                return jsonify({'error': 'Parent document not found'}), 404
        
        new_document = Document(
            title=data['title'],
            content=data.get('content', ''),
            parent_id=parent_id,
            level=parent.level + 1 if parent else 0,
            path=f"{parent.path}/{parent.id}" if parent else "",
            order=data.get('order', 0),
            version=1,
            is_deleted=False,
            is_pinned=data.get('is_pinned', False),
            is_archived=data.get('is_archived', False)
        )

        db_session.add(new_document)
        db_session.commit()

        # 处理标签
        if 'tags' in data and data['tags']:
            for tag_name in data['tags']:
                new_document.add_tag(tag_name)

        # 更新路径
        new_document.path = f"{new_document.path}/{new_document.id}"
        db_session.commit()
        
        result = document_schema.dump(new_document)
        logger.info(f"成功添加文档: {new_document.title}")
        return jsonify(result), 201
    except Exception as e:
        db_session.rollback()
        logger.error(f"添加文档时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while adding the document',
                'details': str(e)
            }
        }), 500


@document_routes.route('/<int:document_id>', methods=['PUT'])
def update_document(document_id):
    logger.info(f"更新文档 ID: {document_id}")
    data = request.json
    
    try:
        # 验证输入数据
        errors = document_schema.validate(data, partial=True)
        if errors:
            logger.error(f"文档验证错误: {errors}")
            return jsonify({
                'error': {
                    'code': 'VALIDATION_ERROR',
                    'message': 'Invalid input data',
                    'details': errors
                }
            }), 400
        
        db_session = get_db_session()
        document = db_session.query(Document).filter(Document.id == document_id).first()
        if not document:
            logger.error(f"文档不存在 ID: {document_id}")
            return jsonify({
                'error': {
                    'code': 'NOT_FOUND',
                    'message': 'Document not found'
                }
            }), 404
        
        # 更新文档字段
        for key, value in data.items():
            if key != 'tags':
                setattr(document, key, value)
        
        # 处理标签
        if 'tags' in data:
            document.update_tags(data['tags'])

        db_session.commit()
        result = document_schema.dump(document)
        logger.info(f"成功更新文档 ID: {document_id}")
        return jsonify(result), 200
    
    except Exception as e:
        db_session.rollback()
        logger.error(f"更新文档时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while updating the document',
                'details': str(e)
            }
        }), 500


@document_routes.route('/<int:document_id>', methods=['DELETE'])
def delete_document(document_id):
    logger.info(f"删除文档 ID: {document_id}")
    db_session = get_db_session()
    
    try:
        document = db_session.query(Document).filter(Document.id == document_id).first()
        if not document:
            logger.error(f"文档不存在 ID: {document_id}")
            return jsonify({
                'error': {
                    'code': 'NOT_FOUND',
                    'message': 'Document not found'
                }
            }), 404
        
        # 软删除
        document.is_deleted = True
        
        # 更新子文档的路径
        for child in document.children:
            child.path = child.path.replace(f"/{document_id}/", "/")
        
        # 从标签中移除文档
        for tag in document.tags:
            document.remove_tag(tag.name)

        document.is_deleted = True
        
        # 更新子文档的路径
        for child in document.children:
            child.path = child.path.replace(f"/{document_id}/", "/")
        
        db_session.commit()
        logger.info(f"成功软删除文档 ID: {document_id}")
        return jsonify({'message': 'Document successfully soft deleted'}), 200
    
    except Exception as e:
        db_session.rollback()
        logger.error(f"删除文档时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while deleting the document',
                'details': str(e)
            }
        }), 500


@document_routes.route('/search', methods=['GET'])
def search_documents():
    logger.info("搜索文档")
    query = request.args.get('q', '')
    tag = request.args.get('tag', '')
    
    db_session = get_db_session()
    documents_query = db_session.query(Document).filter(Document.is_deleted == False)
    
    if query:
        documents_query = documents_query.filter(
            or_(
                Document.title.ilike(f'%{query}%'),
                Document.content.ilike(f'%{query}%')
            )
        )
    
    if tag:
        documents_query = documents_query.join(Document.tags).filter(Tag.name == tag)
    
    documents = documents_query.all()
    result = [doc.to_dict() for doc in documents]
    logger.info(f"搜索到 {len(documents)} 个文档")
    return jsonify(result), 200


@document_routes.route('/<int:document_id>/hard_delete', methods=['DELETE'])
def hard_delete_document(document_id):
    logger.info(f"硬删除文档 ID: {document_id}")
    db_session = get_db_session()
    
    try:
        document = db_session.query(Document).filter(Document.id == document_id).first()
        if not document:
            logger.error(f"文档不存在 ID: {document_id}")
            return jsonify({
                'error': {
                    'code': 'NOT_FOUND',
                    'message': 'Document not found'
                }
            }), 404
        
        # 从标签中移除文档
        for tag in document.tags:
            document.remove_tag(tag.name)

        # 递归删除子文档
        for child in document.children:
            hard_delete_document(child.id)
        
        # 硬删除文档
        db_session.delete(document)
        db_session.commit()
        logger.info(f"成功硬删除文档 ID: {document_id}")
        return jsonify({'message': 'Document successfully hard deleted'}), 200
    
    except Exception as e:
        db_session.rollback()
        logger.error(f"硬删除文档时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while hard deleting the document',
                'details': str(e)
            }
        }), 500
