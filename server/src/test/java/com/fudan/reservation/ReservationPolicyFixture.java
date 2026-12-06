package com.fudan.reservation;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.extension.BeforeAllCallback;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;
import org.junit.jupiter.api.parallel.ResourceLock;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.test.context.junit.jupiter.SpringExtension;

import javax.sql.DataSource;
import java.sql.Connection;
import java.util.Map;

/** Capture before the first setup and restore after all test-specific cleanup, even when either fails. */
@Execution(ExecutionMode.SAME_THREAD)
@ResourceLock("reservation-policy")
@ExtendWith(ReservationPolicyFixture.DatabaseLock.class)
abstract class ReservationPolicyFixture {
    @Autowired JdbcTemplate db;
    private Map<String, Object> original;

    @BeforeEach void capturePolicy() {
        original = db.queryForMap("SELECT max_single_hours, version, updated_by, CAST(updated_at AS CHAR) AS updated_at "
                + "FROM reservation_policy WHERE policy_key='GLOBAL'");
    }

    @AfterEach void restorePolicy() {
        if (original == null) return;
        db.update("UPDATE reservation_policy SET max_single_hours=?, version=?, updated_by=?, updated_at=? WHERE policy_key='GLOBAL'",
                original.get("max_single_hours"), original.get("version"), original.get("updated_by"), original.get("updated_at"));
        original = null;
    }

    /** Refuse a competing process before either its setup or cleanup callbacks can run. */
    static class DatabaseLock implements BeforeAllCallback {
        private static final String LOCK = "SHA2(CONCAT('reservation-it:', DATABASE()), 256)";
        @Override public void beforeAll(ExtensionContext context) throws Exception {
            DataSource dataSource = SpringExtension.getApplicationContext(context).getBean(DataSource.class);
            Connection connection = dataSource.getConnection();
            JdbcTemplate owner = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            try {
                if (!Integer.valueOf(1).equals(owner.queryForObject("SELECT GET_LOCK(" + LOCK + ", 0)", Integer.class))) {
                    throw new IllegalStateException("Another reservation suite owns this test database");
                }
            } catch (RuntimeException failure) {
                connection.close();
                throw failure;
            }
            ExtensionContext.Store store = context.getStore(ExtensionContext.Namespace.create(DatabaseLock.class));
            store.put("policy", (ExtensionContext.Store.CloseableResource) () -> {
                try {
                    owner.queryForObject("SELECT RELEASE_LOCK(" + LOCK + ")", Integer.class);
                } catch (RuntimeException failure) {
                    connection.abort(Runnable::run);
                    throw failure;
                } finally {
                    connection.close();
                }
            });
        }
    }
}
