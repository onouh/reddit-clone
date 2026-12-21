function toIdString(value) {
  if (!value) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (value._id) {
    return value._id.toString();
  }
  return value.toString();
}

function getVoteFromMap(voteMap, commentId) {
  if (!voteMap || !commentId) {
    return 0;
  }
  if (voteMap instanceof Map) {
    return voteMap.get(commentId) || 0;
  }
  if (typeof voteMap === 'object') {
    return voteMap[commentId] || 0;
  }
  return 0;
}

function serializeCommentAuthor(author) {
  if (!author) {
    return null;
  }
  if (typeof author === 'object' && author.username) {
    const id = toIdString(author._id || author.id);
    return {
      _id: author._id || id,
      id,
      username: author.username,
      displayName: author.displayName || author.username,
      avatarFileId: author.avatarFileId || null,
    };
  }
  const id = toIdString(author);
  return id ? { _id: id, id } : null;
}

function compareNodes(sort) {
  return (a, b) => {
    const aActive = a.status === 'active' ? 1 : 0;
    const bActive = b.status === 'active' ? 1 : 0;

    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;

    if (sort === 'new') {
      return bTime - aTime || bActive - aActive;
    }

    if (sort === 'top') {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (bActive !== aActive) {
        return bActive - aActive;
      }
      return bTime - aTime;
    }

    // Default 'best': score weighted slightly by direct reply engagement
    const aBest = a.score + a.replies.length * 0.5;
    const bBest = b.score + b.replies.length * 0.5;
    if (bBest !== aBest) {
      return bBest - aBest;
    }
    if (bActive !== aActive) {
      return bActive - aActive;
    }
    return bTime - aTime;
  };
}

/**
 * Builds a nested comment tree from a flat array in O(N) time.
 * Attaches userVote, isOp, and isMod flags.
 * Preserves [deleted] / [removed by moderator] stubs (clearing author & body)
 * whenever they have surviving descendant replies; prunes hidden leaf nodes.
 *
 * @param {Array<Object>} flatComments - Flat Mongoose lean docs or plain objects
 * @param {Object} options
 * @param {Map<string, number>|Object<string, number>} [options.voteMap]
 * @param {string|Object} [options.postAuthorId]
 * @param {Set<string>|Array<string|Object>} [options.moderatorIds]
 * @param {'best'|'top'|'new'} [options.sort='best']
 * @returns {Array<Object>} Nested comment tree roots
 */
function buildCommentTree(flatComments = [], options = {}) {
  if (!Array.isArray(flatComments) || flatComments.length === 0) {
    return [];
  }

  const {
    voteMap = null,
    postAuthorId = null,
    moderatorIds = [],
    sort = 'best',
  } = options;

  const normalizedSort = sort === 'top' || sort === 'new' ? sort : 'best';
  const postAuthorIdStr = toIdString(postAuthorId);

  const modIdSet = new Set();
  if (moderatorIds instanceof Set) {
    for (const id of moderatorIds) {
      const s = toIdString(id);
      if (s) {
        modIdSet.add(s);
      }
    }
  } else if (Array.isArray(moderatorIds)) {
    for (const id of moderatorIds) {
      const s = toIdString(id);
      if (s) {
        modIdSet.add(s);
      }
    }
  }

  // Pass 1: create normalized node map in O(N)
  const nodeMap = new Map();
  const orderedNodes = [];

  for (const raw of flatComments) {
    const id = toIdString(raw._id || raw.id);
    if (!id) {
      continue;
    }

    const status = raw.status || 'active';
    const isHidden = status === 'deleted' || status === 'removed';
    const rawAuthorId = toIdString(raw.author);

    const node = {
      _id: raw._id || id,
      id,
      post: toIdString(raw.post),
      parentComment: toIdString(raw.parentComment),
      depth: Number.isInteger(raw.depth) && raw.depth >= 0 ? raw.depth : 0,
      status,
      body: isHidden
        ? (status === 'deleted' ? '[deleted]' : '[removed by moderator]')
        : String(raw.body || ''),
      author: isHidden ? null : serializeCommentAuthor(raw.author),
      voteVersion: raw.voteVersion || 0,
      score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : 0,
      userVote: isHidden ? 0 : getVoteFromMap(voteMap, id),
      isOp: !isHidden && Boolean(postAuthorIdStr && rawAuthorId && rawAuthorId === postAuthorIdStr),
      isMod: !isHidden && Boolean(rawAuthorId && modIdSet.has(rawAuthorId)),
      isDeleted: status === 'deleted',
      isRemoved: status === 'removed',
      editedAt: isHidden ? null : (raw.editedAt || null),
      createdAt: raw.createdAt || null,
      updatedAt: raw.updatedAt || null,
      replies: [],
    };

    nodeMap.set(id, node);
    orderedNodes.push(node);
  }

  // Pass 2: break any self-references or parent cycles (O(N)) before linking children
  const visitState = new Map(); // undefined/0 = unvisited, 1 = visiting, 2 = done
  for (const node of orderedNodes) {
    if (!node.parentComment || !nodeMap.has(node.parentComment)) {
      visitState.set(node.id, 2);
      continue;
    }
    if (visitState.get(node.id) === 2) {
      continue;
    }

    const chain = [];
    let current = node;
    while (current && current.parentComment && nodeMap.has(current.parentComment)) {
      const state = visitState.get(current.id);
      if (state === 2) {
        break;
      }
      if (state === 1) {
        // Cycle detected (self-ref or A <-> B): promote this node to root to avoid silently dropping it
        current.parentComment = null;
        break;
      }
      visitState.set(current.id, 1);
      chain.push(current);
      if (current.parentComment === current.id) {
        current.parentComment = null;
        break;
      }
      current = nodeMap.get(current.parentComment);
    }

    for (const item of chain) {
      visitState.set(item.id, 2);
    }
  }

  const roots = [];
  for (const node of orderedNodes) {
    if (node.parentComment && nodeMap.has(node.parentComment)) {
      nodeMap.get(node.parentComment).replies.push(node);
    } else {
      roots.push(node);
    }
  }

  // Pass 3: prune hidden leaf stubs bottom-up and sort sibling lists
  const comparator = compareNodes(normalizedSort);

  function pruneAndSort(nodes) {
    const kept = [];
    for (const node of nodes) {
      if (node.replies.length > 0) {
        node.replies = pruneAndSort(node.replies);
      }

      if (node.status === 'active' || node.replies.length > 0) {
        kept.push(node);
      }
    }
    kept.sort(comparator);
    return kept;
  }

  return pruneAndSort(roots);
}

module.exports = {
  buildCommentTree,
  serializeCommentAuthor,
};
