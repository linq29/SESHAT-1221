use super::{plain_text, text, untitled_sns};
use anyhow::{Context, Result};
use serde_json::Value;
use unicode_casefold::UnicodeCaseFold;

fn fold(s: &str) -> String {
    s.case_fold().collect()
}

pub(super) fn body_text(cfg: &Value, article: &Value) -> String {
    if untitled_sns(cfg, article) {
        fold(
            &[
                plain_text(&article["body"]),
                plain_text(&article["translation"]),
            ]
            .join(" "),
        )
    } else {
        String::new()
    }
}

pub(super) fn has_topic(article: &Value, id: &Value) -> bool {
    article["primaryId"] == *id
        || article["extraIds"]
            .as_array()
            .is_some_and(|topics| topics.contains(id))
}

pub(super) struct Query<'a> {
    term: String,
    topics: Vec<&'a Value>,
}

impl<'a> Query<'a> {
    pub(super) fn new(cfg: &'a Value, input: &str) -> Result<Self> {
        let term = fold(input.trim());
        let topics = cfg["categoryIds"]["topics"]
            .as_object()
            .context("Invalid topics")?
            .iter()
            .filter(|(name, _)| fold(name).contains(&term))
            .map(|(_, id)| id)
            .collect();
        Ok(Self { term, topics })
    }

    pub(super) fn term(&self) -> &str {
        &self.term
    }

    pub(super) fn matches(&self, article: &Value, body_hit: bool) -> bool {
        self.term.is_empty()
            || body_hit
            || ["title", "translated"]
                .iter()
                .any(|key| fold(text(&article[key])).contains(&self.term))
            || self.topics.iter().any(|id| has_topic(article, id))
    }
}
