// SPDX-License-Identifier: MPL-2.0
//
// 部屋にいる人の呼び方（docs/design.ja.md）。2人なら「友だち」、3人以上なら番号で呼ぶ。番号はだれの画面でも同じ：
// ホストが1番、参加者は入った場所の順に2番から。名前を聞かないので、入力も、個人の情報も要らない。

import type {RoomPeer, RoomPerson, RoomState} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

/** How many people a room takes (`ROOM_PEOPLE` of workspace-hub, which is given to this package as types only). */
export const MAX_PEOPLE = 5;

/** More than one other person is there: "your friend" does not say who. */
export const many = (state: RoomState): boolean => state.people.length > 1;
export const numberOf = (person: RoomPerson): number => person === 'host' ? 1 : person === 'guest' ? 2 : Number(person.slice('guest'.length)) + 1;
export const nameOf = (person: RoomPerson, locale: string): string =>
    locale.toLowerCase().startsWith('ja') ? `${numberOf(person)}番の人` : `person ${numberOf(person)}`;
/** What to call `person` here; undefined: "your friend". */
export const calledIn = (state: RoomState, person: RoomPerson | null | undefined, locale: string): string | undefined =>
    person && many(state) ? nameOf(person, locale) : undefined;
export const byNumber = (people: readonly RoomPeer[]): RoomPeer[] => [...people].sort((a, b) => numberOf(a.id) - numberOf(b.id));

/** Who came and went, for those who did not do it themselves: the host is told of who comes by the pairing. */
export function peopleNews(before: RoomState, now: RoomState): {what: 'came' | 'left'; id: RoomPerson}[] {
    if (now.ending || (!many(before) && !many(now))) return [];
    const is = (state: RoomState, id: RoomPerson) => state.people.some(each => each.id === id);
    return [
        ...now.side === 'host' ? [] : byNumber(now.people).filter(({id}) => !is(before, id)).map(({id}) => ({what: 'came' as const, id})),
        ...byNumber(before.people).filter(({id}) => !is(now, id)).map(({id}) => ({what: 'left' as const, id}))
    ];
}
