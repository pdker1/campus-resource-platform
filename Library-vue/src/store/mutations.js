import fudanLibraries from '@/data/fudan-libraries.json';

const libraryOrder = fudanLibraries.map(library => library.name);
const libraryRank = name => libraryOrder.includes(name) ? libraryOrder.indexOf(name) : libraryOrder.length;

export default {
    //初始化
    launch(state, value) {
        state.account = null;
        console.log("launch被调用了");
        state.user.userInfo = {
            avatarUrl:
                "/avatar.svg",
        };
        state.user.hasLogin = false;
        state.user.hasUserInfo = false;
        state.school = {
            hasSchool: false,
            schoolId: null,
            name: null,
            descs: null,
            icon: null,
            background: null,
            libraries: null,
            schoolRule: null,

            options: [],
        };
    },
    updateLogin(state, value) {
        state.user.hasLogin = value;
    },
    // 更新userInfo
    updateUserInfo(state, value) {
        state.user.userInfo = value;
        state.user.hasUserInfo = true;
        state.user.hasLogin = true;
    },
    logout(state, value) {
        state.account = null;
        state.user.hasLogin = false;
        state.user.hasUserInfo = false;
        state.school.hasSchool = false;
        window.localStorage.removeItem('token');
    },
    // 更新学校信息
    updateSchool(state, value) {
        state.school = { ...value, libraries: (value.libraries || []).slice().sort((a, b) => libraryRank(a.name) - libraryRank(b.name)) };
        state.school.hasSchool = true;
    },
    updateOptions(state, value) {
        state.school.options = value;
    },
};
