'use strict';
// A plan Codex wrote in its Plan mode, as its log keeps it: the reply holds it between
// <proposed_plan> lines. The record of the turn's end names the reply without the plan,
// and names none at all when the plan was the whole reply.
const TAG_LINE = /^[ \t]*<\/?proposed_plan>[ \t]*(?:\r?\n|$)/gmu;
const hasPlan = text => /^[ \t]*<proposed_plan>[ \t]*$/mu.test(String(text || ''));
// The reply as a person reads it.
const withoutPlanTags = text => hasPlan(text) ? String(text).replace(TAG_LINE, '').trim() : text;

module.exports = { hasPlan, withoutPlanTags };
