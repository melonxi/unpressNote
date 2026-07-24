import { Node, mergeAttributes } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import Suggestion from '@tiptap/suggestion'
import HashTagComponent from '../HashTagComponent.vue'
import { useTagStore } from '@/store/tagStore'
import { createSuggestion } from './SuggestionManager'

interface HashTagSuggestionItem {
  id: number
  label: string
}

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
        getAttrs: (element) => {
          if (typeof element === 'string') return false

          return {
            id: element.getAttribute('data-hashtag-id'),
            label: element.textContent?.slice(1) ?? '',
          }
        },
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
    console.log('Adding HashTag ProseMirror plugins');
    const tagStore = useTagStore();

    return [
      Suggestion({
        editor: this.editor,
        ...createSuggestion<HashTagSuggestionItem>(
          ({ query }) => {
            console.log('HashTag items query:', query);
            return tagStore.fetchTags().then(() => {
              const tags = tagStore.tags;
              console.log('Fetched tags:', tags);
              const filteredTags = tags
                .filter(item => item.name.toLowerCase().startsWith(query.toLowerCase()))
                .slice(0, 10)
                .map(item => ({ id: item.id, label: item.name }));
              console.log('Filtered tags for suggestion:', filteredTags);
              return filteredTags;
            });
          },
          ({ editor, range, props }) => {
            console.log('HashTag command called with props:', props);
            let tag = props;

            if (!tag.id) {
              console.log('Creating new tag:', tag.label);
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
              console.log('Inserting existing tag:', tag);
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
          '#'
        ),
        pluginKey: new PluginKey('hashTagSuggestion'),
      }),
    ];
  },
});
