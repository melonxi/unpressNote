import { Node, mergeAttributes } from '@tiptap/core';
import { VueRenderer } from '@tiptap/vue-3';
import tippy from 'tippy.js';
import Suggestion from '@tiptap/suggestion';
import HashTagComponent from '../HashTagComponent.vue';
import HashTagSuggestion from '../HashTagSuggestion.vue';

export default Node.create({
  name: 'hashtag',

  group: 'inline',

  inline: true,

  selectable: false,

  atom: true,

  addAttributes() {
    return {
      id: {
        default: null,
      },
      label: {
        default: null,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-hashtag]',
        getAttrs: (element) => ({
          id: element.getAttribute('data-hashtag-id'),
          label: element.textContent.slice(1),
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes({ 'data-type': this.name, 'data-hashtag': '' }, HTMLAttributes),
      ['span', { class: 'hashtag' }, '#' + node.attrs.label]
    ];
  },

  addNodeView() {
    return VueNodeViewRenderer(HashTagComponent);
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: '#',
        command: ({ editor, range, props }) => {
          // 阻止默认的 # 行为
          editor.commands.deleteRange(range);
          editor
            .chain()
            .focus()
            .insertContentAt(range.from, [
              {
                type: this.name,
                attrs: props,
              },
              {
                type: 'text',
                text: ' ',
              },
            ])
            .run();
        },
        items: ({ query }) => {
          const hashtags = [
            { id: '1', label: 'vue' },
            { id: '2', label: 'react' },
            { id: '3', label: 'angular' },
            { id: '4', label: 'svelte' },
            { id: '5', label: 'javascript' },
          ];
          return hashtags.filter(item =>
            item.label.toLowerCase().startsWith(query.toLowerCase())
          ).slice(0, 5);
        },
        render: () => {
          let component;
          let popup;

          return {
            onStart: (props) => {
              component = new VueRenderer(HashTagSuggestion, {
                props,
                editor: this.editor,
              });

              popup = tippy('body', {
                getReferenceClientRect: props.clientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: 'manual',
                placement: 'bottom-start',
              });
            },
            onUpdate(props) {
              component.updateProps(props);

              popup[0].setProps({
                getReferenceClientRect: props.clientRect,
              });
            },
            onKeyDown(props) {
              if (props.event.key === 'Escape') {
                popup[0].hide();
                return true;
              }

              if (props.event.key === 'ArrowUp') {
                component.ref?.upHandler();
                return true;
              }

              if (props.event.key === 'ArrowDown') {
                component.ref?.downHandler();
                return true;
              }

              if (props.event.key === 'Enter') {
                component.ref?.enterHandler();
                props.event.preventDefault();
                return true;
              }

              return false;
            },
            onExit() {
              popup[0].destroy();
              component.destroy();
            },
          };
        },
      }),
    ];
  },
});