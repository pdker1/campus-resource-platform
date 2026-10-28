import { get } from '../utils/web';
export default {
    async Launch({ commit, dispatch, state }) {
        if (!localStorage.getItem('token')) { commit('launch'); return false; }
        try {
            const { data: account } = await get('auth/me');
            state.account = account;
            const [profile, school] = await Promise.all([
                get(account.role === 'admin' ? 'userInfo' : 'student/profile'),
                get(account.role === 'admin' ? 'school' : 'student/school')
            ]);
            commit('updateUserInfo', profile.userInfo || profile.data);
            commit('updateSchool', school.data);
            if (account.role === 'admin') await dispatch('QuerySchoolSimple', school.data.schoolId);
            return true;
        } catch (error) {
            commit('launch');
            return false;
        }
    },
    async QueryUserInfo({ commit }) {
        const data = await get('userInfo');
        commit('updateUserInfo', data.userInfo);
    },
    async QuerySchool({ commit, dispatch }) {
        const { data } = await get('school');
        commit('updateSchool', data);
        await dispatch('QuerySchoolSimple', data.schoolId);
    },
    async QuerySchoolSimple({ commit }, schoolId) {
        const { data } = await get('school/simple', { schoolId });
        commit('updateOptions', data.librarySimpleList.map(library => ({
            value: library.libraryId, label: library.name,
            children: library.roomSimpleList.map(room => ({ value: room.roomId, label: room.name }))
        })));
    }
};
