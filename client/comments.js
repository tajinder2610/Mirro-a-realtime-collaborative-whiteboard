export function commentThreads(comments) {
  const nodes = new Map(comments.map(comment => [String(comment._id), { comment, replies: [] }]));
  const roots = [];
  for (const node of nodes.values()) {
    const seen = new Set([String(node.comment._id)]);
    let parent = node.comment.parent && nodes.get(String(node.comment.parent));
    const direct = parent;
    while (parent && !seen.has(String(parent.comment._id))) {
      seen.add(String(parent.comment._id));
      parent = parent.comment.parent && nodes.get(String(parent.comment.parent));
    }
    if (parent || !direct) roots.push(node);
    else direct.replies.push(node);
  }
  return roots;
}
