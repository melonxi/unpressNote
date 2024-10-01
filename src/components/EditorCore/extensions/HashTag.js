import { Node, mergeAttributes } from '@tiptap/core';
import { VueRenderer, VueNodeViewRenderer } from '@tiptap/vue-3';
import tippy from 'tippy.js';
import Suggestion from '@tiptap/suggestion';
import HashTagComponent from '../HashTagComponent.vue';
import HashTagSuggestion from '../HashTagSuggestion.vue';
import { useTagStore } from '@/store/tagStore';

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
      mergeAttributes({ 'data-type': this.name, 'data-hashtag': '', 'data-hashtag-id': node.attrs.id }, HTMLAttributes),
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
          const tagStore = useTagStore();
          let tag = props;

          if (!tag.id) {
            // 如果标签不存在，添加到 tagStore
            tagStore.addTag({ name: tag.label }).then(newTag => {
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContentAt(range.from, [
                  {
                    type: this.name,
                    attrs: { id: newTag.id, label: newTag.name },
                  },
                  {
                    type: 'text',
                    text: ' ',
                  },
                ])
                .run();
            });
          } else {
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContentAt(range.from, [
                {
                  type: this.name,
                  attrs: tag,
                },
                {
                  type: 'text',
                  text: ' ',
                },
              ])
              .run();
          }
        },
        items: ({ query }) => {
          const tagStore = useTagStore();
          return tagStore.fetchTags().then(() => {
            const tags = tagStore.tags;
            return tags
              .filter(item => item.name.toLowerCase().startsWith(query.toLowerCase()))
              //.slice(0, 5)
              .map(item => ({ id: item.id, label: item.name }));
          });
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

              return component.ref?.onKeyDown(props);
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