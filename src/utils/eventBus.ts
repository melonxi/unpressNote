import mitt from 'mitt'

type AppEvents = {
  'copy-to-doc-chat': string
}

const emitter = mitt<AppEvents>()

export default emitter
