import requests
import json
from pprint import pprint
import unittest
import concurrent.futures
from io import StringIO
import sys
from datetime import datetime

BASE_URL = 'http://127.0.0.1:5000/api'

def print_response(response, operation):
    print(f"\n{operation}:")
    print(f"状态码: {response.status_code}")
    print("响应内容:")
    pprint(response.json())
    print("\n" + "-"*50)

class TestDocumentManagementSystem(unittest.TestCase):
    def setUp(self):
        self.tag1_id = None
        self.tag2_id = None
        self.doc1_id = None
        self.doc2_id = None

    def ensure_tags_and_documents(self):
        # 检查并添加标签1
        response = requests.get(f"{BASE_URL}/tags/search?q=测试标签1")
        if response.status_code == 200 and len(response.json()) == 0:
            response = requests.post(f"{BASE_URL}/tags", json={
                'name': '测试标签1',
                'description': '这是测试标签1的描述',
                'color': '#FF5733'
            })
            print_response(response, "添加标签1")
            if response.status_code == 201:
                self.tag1_id = response.json()['id']
        elif response.status_code == 200 and len(response.json()) > 0:
            self.tag1_id = response.json()[0]['id']

        # 检查并添加标签2
        response = requests.get(f"{BASE_URL}/tags/search?q=测试标签2")
        if response.status_code == 200 and len(response.json()) == 0:
            response = requests.post(f"{BASE_URL}/tags", json={
                'name': '测试标签2',
                'description': '这是测试标签2的描述',
                'color': '#33FF57'
            })
            print_response(response, "添加标签2")
            if response.status_code == 201:
                self.tag2_id = response.json()['id']
        elif response.status_code == 200 and len(response.json()) > 0:
            self.tag2_id = response.json()[0]['id']

        # 检查并添加文档1
        response = requests.get(f"{BASE_URL}/documents/search?q=测试文档1")
        if response.status_code == 200 and len(response.json()) == 0:
            response = requests.post(f"{BASE_URL}/documents", json={
                'title': '测试文档1',
                'content': '这是测试文档1的内容',
                'tags': ['测试标签1']
            })
            print_response(response, "添加文档1")
            if response.status_code == 201:
                self.doc1_id = response.json()['id']
        elif response.status_code == 200 and len(response.json()) > 0:
            self.doc1_id = response.json()[0]['id']

        # 检查并添加文档2
        response = requests.get(f"{BASE_URL}/documents/search?q=测试文档2")
        if response.status_code == 200 and len(response.json()) == 0:
            response = requests.post(f"{BASE_URL}/documents", json={
                'title': '测试文档2',
                'content': '这是测试文档2的内容',
                'tags': ['测试标签1', '测试标签2']
            })
            print_response(response, "添加文档2")
            if response.status_code == 201:
                self.doc2_id = response.json()['id']
        elif response.status_code == 200 and len(response.json()) > 0:
            self.doc2_id = response.json()[0]['id']

    def test_01_tag_operations(self):
        self.ensure_tags_and_documents()
        print("\n开始测试: 标签操作")
        
        # 获取所有标签
        response = requests.get(f"{BASE_URL}/tags")
        print_response(response, "获取所有标签")
        self.assertEqual(response.status_code, 200)

        # 更新标签
        if self.tag1_id:
            data = {
                'name': '更新后的标签1',
                'description': '这是更新后的标签1描述',
                'color': '#5733FF'
            }
            response = requests.put(f"{BASE_URL}/tags/{self.tag1_id}", json=data)
            print_response(response, f"更新标签: {self.tag1_id}")
            self.assertEqual(response.status_code, 200)

        # 搜索标签
        response = requests.get(f"{BASE_URL}/tags/search?q=更新")
        print_response(response, "搜索标签")
        self.assertEqual(response.status_code, 200)

        # 获取标签统计信息
        response = requests.get(f"{BASE_URL}/tags/statistics")
        print_response(response, "获取标签统计信息")
        self.assertEqual(response.status_code, 200)

    def test_02_document_operations(self):
        self.ensure_tags_and_documents()
        print("\n开始测试: 文档操作")
        
        # 获取所有文档
        response = requests.get(f"{BASE_URL}/documents")
        print_response(response, "获取所有文档")
        self.assertEqual(response.status_code, 200)

        # 更新文档
        if self.doc1_id:
            data = {
                'title': '更新后的文档1',
                'content': '这是更新后的文档1内容',
                'tags': ['更新后的标签1', '测试标签2']
            }
            response = requests.put(f"{BASE_URL}/documents/{self.doc1_id}", json=data)
            print_response(response, f"更新文档: {self.doc1_id}")
            self.assertEqual(response.status_code, 200)

        # 搜索文档
        response = requests.get(f"{BASE_URL}/documents/search?q=更新&tag=测试标签2")
        print_response(response, "搜索文档")
        self.assertEqual(response.status_code, 200)

    def test_03_document_tag_association(self):
        self.ensure_tags_and_documents()
        print("\n开始测试: 文档和标签关联操作")
        
        # 更新文档标签
        if self.doc1_id:
            data = {'tags': ['测试标签2']}
            response = requests.put(f"{BASE_URL}/documents/{self.doc1_id}", json=data)
            print_response(response, f"更新文档标签: 文档{self.doc1_id}")
            self.assertEqual(response.status_code, 200)

        # 检查标签统计信息
        response = requests.get(f"{BASE_URL}/tags/statistics")
        print_response(response, "检查标签统计信息")
        self.assertEqual(response.status_code, 200)

        # 从所有文档中移除标签
        if self.tag1_id:
            response = requests.delete(f"{BASE_URL}/tags/{self.tag1_id}/remove_from_documents")
            print_response(response, f"从所有文档中移除标签: {self.tag1_id}")
            self.assertEqual(response.status_code, 200)

        # 再次检查标签统计信息
        response = requests.get(f"{BASE_URL}/tags/statistics")
        print_response(response, "再次检查标签统计信息")
        self.assertEqual(response.status_code, 200)

    def test_04_deletion_operations(self):
        self.ensure_tags_and_documents()
        print("\n开始测试: 删除操作")
        
        # 软删除文档
        if self.doc1_id:
            response = requests.delete(f"{BASE_URL}/documents/{self.doc1_id}")
            print_response(response, f"软删除文档: {self.doc1_id}")
            self.assertEqual(response.status_code, 200)

        # 硬删除文档
        if self.doc2_id:
            response = requests.delete(f"{BASE_URL}/documents/{self.doc2_id}/hard_delete")
            print_response(response, f"硬删除文档: {self.doc2_id}")
            self.assertEqual(response.status_code, 200)

        # 软删除标签
        if self.tag1_id:
            response = requests.delete(f"{BASE_URL}/tags/{self.tag1_id}")
            print_response(response, f"软删除标签: {self.tag1_id}")
            self.assertEqual(response.status_code, 200)

        # 硬删除标签
        if self.tag2_id:
            response = requests.delete(f"{BASE_URL}/tags/{self.tag2_id}/hard_delete")
            print_response(response, f"硬删除标签: {self.tag2_id}")
            self.assertEqual(response.status_code, 200)

        # 最终检查文档和标签
        response = requests.get(f"{BASE_URL}/documents")
        print_response(response, "最终检查所有文档")
        self.assertEqual(response.status_code, 200)

        response = requests.get(f"{BASE_URL}/tags")
        print_response(response, "最终检查所有标签")
        self.assertEqual(response.status_code, 200)

class TestEdgeCases(unittest.TestCase):
    def test_01_invalid_input(self):
        print("\n开始测试: 无效输入")
        
        # 测试添加标签时的无效输入
        response = requests.post(f"{BASE_URL}/tags", json={
            'name': '',  # 空名称
            'description': 'A' * 201,  # 超长描述
            'color': 'invalid_color'  # 无效的颜色代码
        })
        print_response(response, "添加无效标签")
        self.assertEqual(response.status_code, 400)

        # 测试添加文档时的无效输入
        response = requests.post(f"{BASE_URL}/documents", json={
            'title': '',  # 空标题
            'content': 'A' * 10001,  # 超长内容
            'tags': ['non_existent_tag']  # 不存在的标签
        })
        print_response(response, "添加无效文档")
        self.assertEqual(response.status_code, 400)

    def test_02_non_existent_resources(self):
        print("\n开始测试: 访问不存在的资源")
        
        # 尝试更新不存在的标签
        response = requests.put(f"{BASE_URL}/tags/99999", json={'name': 'Updated Tag'})
        print_response(response, "更新不存在的标签")
        self.assertEqual(response.status_code, 404)

        # 尝试删除不存在的文档
        response = requests.delete(f"{BASE_URL}/documents/99999")
        print_response(response, "删除不存在的文档")
        self.assertEqual(response.status_code, 404)

    def test_03_duplicate_resources(self):
        print("\n开始测试: 创建重复资源")
        
        # 创建一个标签
        response = requests.post(f"{BASE_URL}/tags", json={
            'name': 'Unique Tag',
            'description': 'This is a unique tag',
            'color': '#FFFFFF'
        })
        self.assertEqual(response.status_code, 201)

        # 尝试创建同名标签
        response = requests.post(f"{BASE_URL}/tags", json={
            'name': 'Unique Tag',
            'description': 'This is another tag with the same name',
            'color': '#000000'
        })
        print_response(response, "创建重复标签")
        self.assertEqual(response.status_code, 400)

    def test_04_concurrent_operations(self):
        print("\n开始测试: 并发操作")
        
        def create_tag(name):
            return requests.post(f"{BASE_URL}/tags", json={
                'name': name,
                'description': f'This is tag {name}',
                'color': '#FFFFFF'
            })

        # 并发创建多个标签
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
            future_to_tag = {executor.submit(create_tag, f"Concurrent Tag {i}"): i for i in range(5)}
            for future in concurrent.futures.as_completed(future_to_tag):
                tag = future_to_tag[future]
                try:
                    response = future.result()
                    print_response(response, f"并发创建标签 {tag}")
                    self.assertIn(response.status_code, [201, 400])  # 201 for success, 400 for duplicate
                except Exception as exc:
                    print(f'标签 {tag} 生成异常: {exc}')

    def test_05_large_data_handling(self):
        print("\n开始测试: 处理大量数据")
        
        # 创建包含大量标签的文档
        large_tag_list = [f"Large Tag {i}" for i in range(1000)]
        response = requests.post(f"{BASE_URL}/documents", json={
            'title': 'Document with Many Tags',
            'content': 'This document has many tags',
            'tags': large_tag_list
        })
        print_response(response, "创建包含大量标签的文档")
        self.assertIn(response.status_code, [201, 400])  # 201 for success, 400 if there's a limit

    def test_06_special_characters(self):
        print("\n开始测试: 特殊字符处理")
        
        special_chars = "!@#$%^&*()_+{}[]|\\:;\"'<>,.?/~`"
        response = requests.post(f"{BASE_URL}/tags", json={
            'name': f"Special Char Tag {special_chars}",
            'description': f"This tag contains special characters: {special_chars}",
            'color': '#FFFFFF'
        })
        print_response(response, "创建包含特殊字符的标签")
        self.assertEqual(response.status_code, 201)

class TestRunner:
    def __init__(self):
        pass

if __name__ == '__main__':
    test_report_file = "test_report.txt"
    
    # 重定向标准输出到文件
    with open(test_report_file, "w", encoding="utf-8") as f:
        runner = unittest.TextTestRunner(stream=f, verbosity=2)
        unittest.main(testRunner=runner, exit=False)
    
    print(f"测试报告已保存到 {test_report_file}")
