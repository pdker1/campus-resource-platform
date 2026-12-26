package com.fudan.workflow;

import org.springframework.beans.factory.InitializingBean;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Component;
import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

@Component
@DependsOn("dataSourceScriptDatabaseInitializer")
public class WorkflowSchemaInitializer implements InitializingBean {
    private final DataSource dataSource;

    public WorkflowSchemaInitializer(DataSource dataSource) { this.dataSource = dataSource; }

    @Override
    public void afterPropertiesSet() throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            try (Statement statement = connection.createStatement();
                 ResultSet lock = statement.executeQuery("SELECT GET_LOCK('fudan_workflow_schema',10)")) {
                if (!lock.next() || lock.getInt(1) != 1) throw new SQLException("Workflow schema is locked");
            }
            try {
                // 每条DDL可独立提交，启动重试按实际列恢复，外部工单号始终保留。
                if (!hasColumn(connection, "work_order_id")) {
                    execute(connection, "ALTER TABLE workflow_repair_order CHANGE COLUMN id work_order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL");
                }
                if (!hasColumn(connection, "id")) {
                    execute(connection, "ALTER TABLE workflow_repair_order ADD COLUMN id BIGINT NOT NULL AUTO_INCREMENT FIRST, DROP PRIMARY KEY, ADD PRIMARY KEY(id), ADD UNIQUE KEY uk_workflow_repair_order(work_order_id)");
                }
                if (!hasColumn(connection, "sync_status")) {
                    execute(connection, "ALTER TABLE workflow_repair_order ADD COLUMN sync_status VARCHAR(16) NOT NULL DEFAULT 'CONFIRMED'");
                }
                execute(connection, "UPDATE workflow_repair_order SET sync_status='PENDING' WHERE pending_target IS NOT NULL AND sync_status='CONFIRMED'");
                RepairSchemaUpgrade.apply(connection);
                // 两张 M2 表各自原子升级，中途重启时只补未完成的步骤。
                org.springframework.jdbc.datasource.init.ScriptUtils.executeSqlScript(connection,
                        new org.springframework.core.io.ClassPathResource("db/migrations/20261226-classroom-withdrawal.sql"));
            } finally {
                execute(connection, "DO RELEASE_LOCK('fudan_workflow_schema')");
            }
        }
    }

    private boolean hasColumn(Connection connection, String column) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name=?")) {
            query.setString(1, column);
            try (ResultSet result = query.executeQuery()) { result.next(); return result.getInt(1) > 0; }
        }
    }

    private void execute(Connection connection, String sql) throws SQLException {
        try (Statement statement = connection.createStatement()) { statement.execute(sql); }
    }
}
