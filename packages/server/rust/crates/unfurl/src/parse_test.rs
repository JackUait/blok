use base64::Engine;

use crate::parse::{Metadata, parse};
use crate::test_json::{field, items, load, string, text};

// unfurl-html.json is what C#'s UnfurlMetadataParser answers;
// UnfurlHtmlFixtureTests recomputes it.
#[test]
fn parse_matches_the_c_sharp_parser() {
    let fixture = load("unfurl-html.json");
    let cases = items(field(&fixture, "cases"));
    let answers = items(field(&fixture, "answers"));
    assert!(!cases.is_empty() && cases.len() == answers.len());
    let mut failures = Vec::new();
    for (c, want) in cases.iter().zip(answers) {
        let body = match text(field(c, "html")) {
            Some(html) => html.into_bytes(),
            None => base64::engine::general_purpose::STANDARD
                .decode(string(c, "htmlBase64"))
                .unwrap(),
        };
        let want = Metadata {
            title: string(want, "title"),
            description: string(want, "description"),
            image: string(want, "image"),
            favicon: string(want, "favicon"),
            domain: string(want, "domain"),
            oembed: string(want, "oembed"),
        };
        let got = parse(&body, &string(c, "url"));
        if got != want {
            failures.push(format!(
                "{}:\n got {got:?}\nwant {want:?}",
                string(c, "name")
            ));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[test]
fn text_and_tags_moved_out_of_a_table_cost_the_same_each() {
    let fastest = |count: usize| {
        let page = format!("<table>{}", "<br>".repeat(count));
        (0..3)
            .map(|_| {
                let start = std::time::Instant::now();
                parse(page.as_bytes(), "https://example.com/");
                start.elapsed()
            })
            .min()
            .unwrap()
    };
    let (small, large) = (fastest(10_000), fastest(80_000));
    // 8 times the tags: 8 times the work, or 64 when each looks past all others.
    assert!(
        large < small * 24,
        "{small:?} for 10000, {large:?} for 80000"
    );
}

#[test]
fn a_page_nested_too_deep_costs_its_length() {
    // Each paragraph reopens every tag before it.
    let page: String = (0..40_000).map(|i| format!("<p><b id={i}></p>")).collect();
    let start = std::time::Instant::now();
    parse(page.as_bytes(), "https://example.com/");
    let elapsed = start.elapsed();
    assert!(elapsed.as_secs() < 5, "{elapsed:?}");
}

#[test]
fn a_tag_with_countless_attributes_costs_its_length() {
    let names: String = (0..200_000).map(|i| format!(" a{i}=\"<b>\"")).collect();
    // The comment and the script end in what would be an open tag.
    let page = format!(
        "<!-- <i x=\" --><script>\"<i x='\"</script><svg><![CDATA[ <i x=\" ]]></svg><meta{names} PROPERTY='og:title' content=Last/><title>Tag</title>"
    );
    let start = std::time::Instant::now();
    let metadata = parse(page.as_bytes(), "https://example.com/");
    let elapsed = start.elapsed();
    assert_eq!(metadata.title, "Last/");
    assert!(elapsed.as_secs() < 5, "{elapsed:?}");
}

#[test]
fn text_after_a_tag_may_start_with_any_character() {
    let html = "<title>\u{e9}t\u{e9}</title><p>\u{1f600}<b>";
    assert_eq!(
        parse(html.as_bytes(), "https://example.com/").title,
        "\u{e9}t\u{e9}"
    );
}
