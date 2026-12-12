from shelf.transcript import clock, merge_lines, parse_vtt, part_at, part_ranges

VTT = ('﻿WEBVTT\n\n1\n00:00:00.000 --> 00:00:03.700\nOK，大家好\n\n'
       '2\n00:00:03.700 --> 00:00:07.400\n今天<c>是</c>\n第二行\n\n'
       '00:35.000 --> 00:38.000\n下一段\n\n00:38.000 --> 00:40.000\n下一段\n')


def test_clock():
    assert clock(5) == '0:00:05' and clock(3725.9) == '1:02:05'


def test_parse_vtt_edge_cases():
    assert parse_vtt(VTT) == [(0.0, 3.7, 'OK，大家好'), (3.7, 7.4, '今天是 第二行'),
                              (35.0, 38.0, '下一段'), (38.0, 40.0, '下一段')]
    assert parse_vtt('WEBVTT\n\n') == []


def test_merge_lines():
    cues = parse_vtt(VTT)
    assert merge_lines(cues) == ['[0:00:00] OK，大家好 今天是 第二行', '[0:00:35] 下一段']
    assert merge_lines(cues, start=30) == ['[0:00:35] 下一段']
    assert merge_lines(cues, start=0, end=3) == ['[0:00:00] OK，大家好']


def test_part_at():
    parts = [dict(start=0, title='a'), dict(start=100, title='b')]
    assert part_at(parts, 99.6) == 1 and part_at(parts, 99) == 0 and part_at([], 10) is None


def test_part_ranges_without_length():
    parts = [dict(start=0, title='a'), dict(start=100, title='b')]
    assert part_ranges(parts, 300) == [dict(n=0, number=1, title='a', start=0, end=100),
                                       dict(n=1, number=2, title='b', start=100, end=300)]
    assert part_ranges(parts, 0)[-1]['end'] is None
