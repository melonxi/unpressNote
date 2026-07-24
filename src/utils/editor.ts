import { generateJSON } from '@tiptap/html'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Heading from '@tiptap/extension-heading'
import BulletList from '@tiptap/extension-bullet-list'
import OrderedList from '@tiptap/extension-ordered-list'
import ListItem from '@tiptap/extension-list-item'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Strike from '@tiptap/extension-strike'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import CodeBlock from '@tiptap/extension-code-block'
import Blockquote from '@tiptap/extension-blockquote'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import MarkdownIt from 'markdown-it'
import type { JSONContent } from '@tiptap/core'

const extensions = [
  Document,
  Paragraph,
  Text,
  Heading,
  TaskList,
  TaskItem,
  BulletList,
  OrderedList,
  ListItem,
  Bold,
  Italic,
  Strike,
  Link,
  Image,
  CodeBlock,
  Blockquote,
  HorizontalRule,
  Table,
  TableRow,
  TableCell,
  TableHeader,
]

const cleanHtml = (html: string): string => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    return doc.body.innerHTML;
}

export const htmlToJson = (html: string): JSONContent => {
  return generateJSON(cleanHtml(html), extensions);
}

export const markdownToHtml = (markdown: string): string => {
  const md = new MarkdownIt()
  return md.render(markdown)
}
