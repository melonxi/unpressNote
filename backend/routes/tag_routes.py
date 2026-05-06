# routes/tag_routes.py
from flask import Blueprint, request, jsonify
from models import Tag
from models.document import document_tag
from database import get_db_session
from logger import get_logger
from marshmallow import Schema, fields, validate
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError

logger = get_logger('routes')

tag_routes = Blueprint('tag_routes', __name__)

# Marshmallow schema for validation and serialization
class TagSchema(Schema):
    id = fields.Int(dump_only=True)
    name = fields.Str(required=True, validate=validate.Length(min=1, max=50))
    description = fields.Str(allow_none=True, validate=validate.Length(max=200))
    color = fields.Str(allow_none=True, validate=validate.Length(equal=7))  # HEX color code
    parent_id = fields.Int(allow_none=True)
    usage_count = fields.Int(dump_only=True)
    is_deleted = fields.Bool(dump_only=True)
    created_at = fields.DateTime(dump_only=True)
    updated_at = fields.DateTime(dump_only=True)

tag_schema = TagSchema()
tags_schema = TagSchema(many=True)

@tag_routes.route('/', methods=['GET'])
def get_tags():
    logger.info("获取所有标签")
    db_session = get_db_session()
    tags = db_session.query(Tag).filter(Tag.is_deleted == False).all()
    result = tags_schema.dump(tags)
    logger.info(f"成功获取 {len(tags)} 个标签")
    return jsonify(result), 200

@tag_routes.route('/', methods=['POST'])
def add_tag():
    logger.info("开始添加新标签")
    data = request.json
    errors = tag_schema.validate(data)
    if errors:
        logger.error(f"标签验证错误: {errors}")
        return jsonify({
            'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Invalid input data',
                'details': errors
            }
        }), 400
    
    db_session = get_db_session()
    
    try:
        new_tag = Tag(
            name=data['name'],
            description=data.get('description'),
            color=data.get('color'),
            parent_id=data.get('parent_id')
        )
        db_session.add(new_tag)
        db_session.commit()
        
        result = tag_schema.dump(new_tag)
        logger.info(f"成功添加新标签: {new_tag.name}, ID: {new_tag.id}")
        return jsonify(result), 201
    except IntegrityError as e:
        db_session.rollback()
        logger.error(f"添加标签时发生完整性错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DUPLICATE_TAG',
                'message': 'A tag with this name already exists',
                'details': str(e)
            }
        }), 400
    except Exception as e:
        db_session.rollback()
        logger.error(f"添加标签时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while adding the tag',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/<int:tag_id>', methods=['PUT'])
def update_tag(tag_id):
    logger.info(f"更新标签 ID: {tag_id}")
    data = request.json
    errors = tag_schema.validate(data, partial=True)
    if errors:
        logger.error(f"标签验证错误: {errors}")
        return jsonify({
            'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Invalid input data',
                'details': errors
            }
        }), 400
    
    db_session = get_db_session()
    tag = db_session.query(Tag).filter(Tag.id == tag_id).first()
    if not tag:
        logger.error(f"标签不存在 ID: {tag_id}")
        return jsonify({
            'error': {
                'code': 'NOT_FOUND',
                'message': 'Tag not found'
            }
        }), 404
    
    try:
        for key, value in data.items():
            setattr(tag, key, value)
        
        db_session.commit()
        
        # 更新使用计数
        Tag.update_usage_count(tag_id)
        
        result = tag_schema.dump(tag)
        logger.info(f"成功更新标签 ID: {tag_id}")
        return jsonify(result), 200
    except Exception as e:
        db_session.rollback()
        logger.error(f"更新标签时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while updating the tag',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/<int:tag_id>', methods=['DELETE'])
def delete_tag(tag_id):
    logger.info(f"软删除标签 ID: {tag_id}")
    db_session = get_db_session()
    tag = db_session.query(Tag).filter(Tag.id == tag_id).first()
    if not tag:
        logger.error(f"标签不存在 ID: {tag_id}")
        return jsonify({
            'error': {
                'code': 'NOT_FOUND',
                'message': 'Tag not found'
            }
        }), 404
    
    try:
        tag.is_deleted = True
        db_session.commit()
        
        # 更新使用计数
        Tag.update_usage_count(tag_id)
        
        logger.info(f"成功软删除标签 ID: {tag_id}")
        return jsonify({'message': 'Tag successfully soft deleted'}), 200
    except Exception as e:
        db_session.rollback()
        logger.error(f"软删除标签时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while soft deleting the tag',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/<int:tag_id>/hard_delete', methods=['DELETE'])
def hard_delete_tag(tag_id):
    logger.info(f"硬删除标签 ID: {tag_id}")
    db_session = get_db_session()
    tag = db_session.query(Tag).filter(Tag.id == tag_id).first()
    if not tag:
        logger.error(f"标签不存在 ID: {tag_id}")
        return jsonify({
            'error': {
                'code': 'NOT_FOUND',
                'message': 'Tag not found'
            }
        }), 404
    
    try:
        # 从关联表中删除所有与该标签相关的记录
        db_session.execute(document_tag.delete().where(document_tag.c.tag_id == tag_id))
        
        # 硬删除标签
        db_session.delete(tag)
        db_session.commit()
        logger.info(f"成功硬删除标签 ID: {tag_id}")
        return jsonify({'message': 'Tag successfully hard deleted'}), 200
    except Exception as e:
        db_session.rollback()
        logger.error(f"硬删除标签时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while hard deleting the tag',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/<int:tag_id>/remove_from_documents', methods=['DELETE'])
def remove_tag_from_documents(tag_id):
    logger.info(f"从所有文档中移除标签 ID: {tag_id}")
    db_session = get_db_session()
    tag = db_session.query(Tag).filter(Tag.id == tag_id).first()
    if not tag:
        logger.error(f"标签不存在 ID: {tag_id}")
        return jsonify({
            'error': {
                'code': 'NOT_FOUND',
                'message': 'Tag not found'
            }
        }), 404
    
    try:
        # 从关联表中删除所有与该标签相关的记录
        db_session.execute(document_tag.delete().where(document_tag.c.tag_id == tag_id))
        
        # 删除标签
        db_session.delete(tag)
        db_session.commit()
        logger.info(f"成功从所有文档中移除标签并删除标签 ID: {tag_id}")
        return jsonify({'message': 'Tag removed from all documents and deleted'}), 200
    except Exception as e:
        db_session.rollback()
        logger.error(f"从文档中移除标签并删除标签时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while removing the tag from documents and deleting it',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/search', methods=['GET'])
def search_tags():
    logger.info("搜索标签")
    query = request.args.get('q', '')
    
    db_session = get_db_session()
    tags_query = db_session.query(Tag).filter(Tag.is_deleted == False)
    
    if query:
        tags_query = tags_query.filter(
            or_(
                Tag.name.ilike(f'%{query}%'),
                Tag.description.ilike(f'%{query}%')
            )
        )
    
    tags = tags_query.all()
    result = tags_schema.dump(tags)
    logger.info(f"搜索到 {len(tags)} 个标签")
    return jsonify(result), 200

@tag_routes.route('/statistics', methods=['GET'])
def get_tag_statistics():
    logger.info("获取标签统计信息")
    try:
        statistics = Tag.get_tag_statistics()
        result = [
            {
                'id': tag.id,
                'name': tag.name,
                'usage_count': tag.usage_count,
                'last_usage_update': tag.last_usage_update
            } for tag in statistics
        ]
        logger.info(f"成功获取 {len(result)} 个标签的统计信息")
        return jsonify(result), 200
    except Exception as e:
        logger.error(f"获取标签统计信息时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while fetching tag statistics',
                'details': str(e)
            }
        }), 500

@tag_routes.route('/update_statistics', methods=['POST'])
def update_tag_statistics():
    logger.info("更新所有标签的使用计数")
    try:
        Tag.update_all_usage_counts()
        logger.info("成功更新所有标签的使用计数")
        return jsonify({'message': 'All tag usage counts updated successfully'}), 200
    except Exception as e:
        logger.error(f"更新标签使用计数时发生错误: {str(e)}")
        return jsonify({
            'error': {
                'code': 'DATABASE_ERROR',
                'message': 'An error occurred while updating tag usage counts',
                'details': str(e)
            }
        }), 500
