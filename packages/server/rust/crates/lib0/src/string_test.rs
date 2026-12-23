use crate::Writer;

/// Half surrogates in every place, on their own and beside other text.
#[test]
fn a_string_is_written_as_text_encoder_writes_it() {
    let units = [
        0x61, 0x7f, 0x80, 0x7ff, 0x800, 0xffff, 0xd83d, 0xde00, 0xdfff,
    ];
    let mut state = 1_u32;
    for _ in 0..20_000 {
        let mut next = |limit: usize| {
            state = state.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (state >> 16) as usize % limit
        };
        let text: Vec<u16> = (0..next(9)).map(|_| units[next(units.len())]).collect();
        let (mut got, mut want) = (Writer::new(), Writer::new());
        got.write_var_string(&text);
        want.write_var_bytes(String::from_utf16_lossy(&text).as_bytes());
        assert_eq!(got.bytes(), want.bytes(), "{text:04x?}");
    }
}
