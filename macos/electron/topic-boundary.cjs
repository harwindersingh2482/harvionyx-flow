// Repair a narrow attachment error in smart layout. A discussion followed
// by named participants can lose its topic to an unrelated new subject.
// Explicit spoken breaks are expanded later and strict mode bypasses this.
function attachDiscussionTopic(text, allowShift = true) {
  // When the pause is already after the topic, only repair the punctuation.
  text = text.replace(/(\b(?:discussion|conversation|meeting|call|spoke|talked|met|chat)\s+with\s+[^.!?\n]{1,160})\.[ \t]+(Regarding|Concerning|About) ((?:our|the|their|my|your) [\p{L}\p{M}\d'’ -]{2,95})[,.]?(?=\n\n)/gu,
    (whole, previous, connector, topic) => /\b(?:about|regarding|concerning)\b/i.test(previous)
      ? whole : previous + ' ' + connector.toLowerCase() + ' ' + topic + '.');
  if (!allowShift) return text;
  const boundary = /([^\n.!?]{1,300})\.[ \t]*\n[ \t]*\n[ \t]*(Regarding|Concerning|About) ((?:our|the|their|my|your) [\p{L}\p{M}\d'’ -]{2,95}),[ \t]+((?:our|their|the|my|your) (?:[\p{L}-]+ ){0,3}(?:team|department|company|group|engineers|developers|staff) (?:is|are|has|have|will|was|were)\b)/gu;
  return text.replace(boundary, (whole, previous, connector, topic, next) => {
    const discussion = /\b(?:discussion|conversation|meeting|call|spoke|talked|met|chat)\s+with\s+(.+)$/i.exec(previous);
    if (!discussion || !/^\p{Lu}/u.test(discussion[1]) ||
        /\b(?:about|regarding|concerning|on|because|before|after|yesterday|today|tomorrow)\b/i.test(discussion[1])) return whole;
    // A topic heading for a related next sentence is genuinely ambiguous.
    if (/\b(?:this|that|it)\b/i.test(topic)) return whole;
    return previous + ' ' + connector.toLowerCase() + ' ' + topic + '.\n\n' +
      next[0].toUpperCase() + next.slice(1);
  });
}
module.exports = { attachDiscussionTopic };
