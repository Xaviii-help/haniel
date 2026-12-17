import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { LogEntry } from '../lib/conversation'

export function MessageBox({ entry, elapsed }: { entry: LogEntry; elapsed: number }) {
  if (entry.kind === 'user') {
    return <div className="user-line wrap-anywhere">{entry.text}</div>
  }

  const isNotice = entry.kind === 'notice'
  const title = isNotice ? '《Notice》' : `《${entry.label ?? 'Answer'}》`
  const classes = ['box', isNotice ? 'notice' : 'answer', entry.tone === 'error' ? 'error' : '', entry.pending ? 'pending' : '']

  return (
    <article className={classes.filter(Boolean).join(' ')}>
      <div className="box-title">{title}</div>
      <div className="box-body wrap-anywhere">
        {isNotice ? (
          <p>{entry.pending ? `${entry.text} ${elapsed}s` : entry.text}</p>
        ) : (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
              // Never load images: a reply could embed a URL that leaks the chat to another site.
              img: ({ alt }) => <span className="img-placeholder">[image: {alt || 'untitled'}]</span>,
            }}
          >
            {entry.text}
          </ReactMarkdown>
        )}
      </div>
    </article>
  )
}
