use super::text;
use serde_json::Value;
use unicode_casefold::UnicodeCaseFold;

fn fold(s: &str) -> String {
    s.case_fold().collect()
}

pub(super) fn has_topic(article: &Value, id: &Value) -> bool {
    article["primaryId"] == *id
        || article["extraIds"]
            .as_array()
            .is_some_and(|topics| topics.contains(id))
}

pub(super) struct Query {
    term: String,
}

impl Query {
    pub(super) fn new(input: &str) -> Self {
        Self {
            term: fold(input.trim()),
        }
    }

    pub(super) fn matches(&self, article: &Value) -> bool {
        self.term.is_empty()
            || [
                "author",
                "translatedAuthor",
                "title",
                "subtitle",
                "translated",
                "translatedSubtitle",
            ]
            .iter()
            .any(|key| fold(text(&article[key])).contains(&self.term))
    }
}
