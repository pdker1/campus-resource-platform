export default {
    install(Vue) {
        Vue.directive('resize', {
            inserted(el, binding) {
                const observer = new ResizeObserver(() => binding.value());
                observer.observe(el);
                el.__resizeObserver = observer;
            },
            unbind(el) { if (el.__resizeObserver) el.__resizeObserver.disconnect(); }
        });
    }
};
